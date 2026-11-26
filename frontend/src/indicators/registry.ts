/**
 * Indicator registry. Built-ins + user indicators loaded from source code at runtime.
 *
 * User indicator format (paste into "Özel indikatör" dialog):
 *
 *   return {
 *     id: 'my_ma', name: 'Benim Ortalamam', shortName: 'MyMA', overlay: true,
 *     params: [{ key: 'length', label: 'Uzunluk', type: 'number', default: 20 }],
 *     plots: [{ key: 'ma', label: 'MA', type: 'line', color: '#00bcd4', lineWidth: 2 }],
 *     compute(bars, p) { return { ma: ta.wma(ta.close(bars), p.length) }; }
 *   };
 *
 * The code runs with `ta` (see ./ta.ts) in scope.
 */
import type { CustomIndicatorSource, IndicatorInstance } from '../types';
import { mrc } from './defs/mrc';
import * as std from './defs/standard';
import * as ta from './ta';
import type { IndicatorDefinition } from './types';

export const BUILTINS: IndicatorDefinition[] = [
  mrc, std.smaDef, std.emaDef, std.supertrendDef, std.vwapDef, std.bbDef, std.atrDef,
  std.rsiDef, std.macdDef, std.stochDef, std.obvDef,
];

const custom = new Map<string, IndicatorDefinition>();

export function loadCustom(src: CustomIndicatorSource): IndicatorDefinition {
  const factory = new Function('ta', `"use strict";\n${src.code}`);
  const def = factory(ta) as IndicatorDefinition;
  if (!def || typeof def.compute !== 'function' || !def.id || !Array.isArray(def.plots)) {
    throw new Error('Geçersiz indikatör: id, plots ve compute() zorunlu');
  }
  def.params ??= [];
  def.category = 'Kullanıcı';
  def.shortName ??= def.name ?? def.id;
  custom.set(def.id, def);
  return def;
}

export function syncCustom(list: CustomIndicatorSource[]): string[] {
  custom.clear();
  const errors: string[] = [];
  for (const s of list) {
    try { loadCustom(s); } catch (e) { errors.push(`${s.id}: ${(e as Error).message}`); }
  }
  return errors;
}

export function allDefinitions(): IndicatorDefinition[] {
  return [...BUILTINS, ...custom.values()];
}

export function getDefinition(id: string): IndicatorDefinition | undefined {
  return BUILTINS.find((d) => d.id === id) ?? custom.get(id);
}

export function newInstance(def: IndicatorDefinition): IndicatorInstance {
  const params: IndicatorInstance['params'] = {};
  def.params.forEach((p) => (params[p.key] = p.default));
  const styles: IndicatorInstance['styles'] = {};
  def.plots.forEach((p) => (styles[p.key] = { color: p.color, lineWidth: p.lineWidth ?? 1, visible: true }));
  const fills: IndicatorInstance['fills'] = {};
  def.fills?.forEach((f) => (fills[f.key] = f.color));
  return { uid: Math.random().toString(36).slice(2, 10), defId: def.id, params, styles, fills, visible: true };
}

export function instanceTitle(inst: IndicatorInstance): string {
  const def = getDefinition(inst.defId);
  if (!def) return inst.defId;
  if (def.id === 'mrc') {
    const len = inst.params.length ?? 200;
    const im = inst.params.innermult ?? 1;
    const om = inst.params.outermult ?? 2.415;
    const filt = inst.params.filter && inst.params.filter !== 'SuperSmoother' ? `, ${inst.params.filter}` : '';
    return `MRC (${len}, ${im}, ${om}${filt})`;
  }
  const vals = def.params.filter((p) => p.type !== 'boolean').slice(0, 3).map((p) => inst.params[p.key]);
  return `${def.shortName}${vals.length ? ' (' + vals.join(', ') + ')' : ''}`;
}
