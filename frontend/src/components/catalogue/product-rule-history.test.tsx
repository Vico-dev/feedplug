import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { ProductRuleHistory } from './product-rule-history';
it('conserve une trace visible après réimport via les révisions, sans doublons', async () => {
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 const node=document.createElement('div');const root=createRoot(node);
 const change={ruleId:'r',ruleName:'Score produit',field:'customfields.score',before:null,after:42,appliedAt:'2026-10-23T10:00:00Z'};
 await act(async()=>root.render(<ProductRuleHistory customfields={{}} revisions={[{snapshot:{customfields:{_ruleHistory:[change]}}},{snapshot:{customfields:{_ruleHistory:[change]}}}]} />));
 expect(node.querySelectorAll('details')).toHaveLength(1);
 expect(node.textContent).toContain('Score produit');expect(node.textContent).toContain('Non renseigné');expect(node.textContent).toContain('42');
 await act(async()=>root.unmount());
});
