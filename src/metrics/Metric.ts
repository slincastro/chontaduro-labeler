import * as vscode from 'vscode';

export interface MetricResult {
  label: string;
  value: number;
  lineNumber?: number;
  duplicatedBlocks?: { startLine: number, endLine: number, blockId?: string }[];
  loopBlocks?: { startLine: number, endLine: number, loopType: string }[];
  methodBlocks?: { startLine: number, endLine: number, size: number, name?: string }[];
  constructorBlocks?: { startLine: number, endLine: number, name?: string }[];
}

export interface MetricAction {
  method: string;
}

/**
 * Whether a value above the project baseline is a bad sign, a good sign, or neither.
 *
 * Required on purpose (SPEC-005 FR-5.2): a new metric must state its polarity, or the graph
 * detail panel would guess — and guessing paints high cohesion as an alarm.
 *
 * Use `neutral` when the number carries no quality judgement, including when it is a category
 * encoded as a number (see `objectType`) where a deviation from the mean is meaningless.
 */
export type MetricPolarity = 'higher-is-worse' | 'higher-is-better' | 'neutral';

export interface Metric {
  name: string;
  description: string;
  polarity: MetricPolarity;
  hasAction?: boolean;
  action?: MetricAction;
  extract(document: vscode.TextDocument): MetricResult;
}
