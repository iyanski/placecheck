import { Fragment, type ReactNode } from 'react';
import { t, type Vars } from '.';

/**
 * Translate a sentence that holds links or emphasis: t('Results for {q}.', ...) with {q} replaced by
 * a React node, so word order can change between languages.
 */
export function tr(s: string, nodes: Record<string, ReactNode>, vars?: Vars): ReactNode {
  const parts = t(s, vars).split(/\{(\w+)\}/);
  return parts.map((p, i) => <Fragment key={i}>{i % 2 ? (nodes[p] ?? `{${p}}`) : p}</Fragment>);
}
