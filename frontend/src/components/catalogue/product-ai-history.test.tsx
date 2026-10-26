import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {ProductAiHistory} from './product-ai-history';
import {ProductImportIssues} from './product-import-issues';
it('deduplicates revisions and shows explicit before/after values and destination scope',()=>{
 const entry={id:'1',appliedAt:'2026-10-26T10:00:00Z',platform:'gmc',destinationId:'fr',changes:[{field:'title',before:'Ancien',after:'Nouveau',scope:'diffusion'}]};
 const cf={_aiHistory:[entry]};const html=renderToStaticMarkup(<ProductAiHistory customfields={cf} revisions={[{snapshot:{customfields:cf}}]}/>);
 expect(html.match(/<details/g)).toHaveLength(1);expect(html).toContain('Ancien');expect(html).toContain('Nouveau');expect(html).toContain('Version de destination');
});
it('does not pretend to reconstruct missing historical AI applications',()=>{
 expect(renderToStaticMarkup(<ProductAiHistory customfields={{}}/>)).toContain('depuis l’activation');
});
it('identifies import issues as source observations rather than current product status',()=>{
 expect(renderToStaticMarkup(<ProductImportIssues customfields={{_importIssues:[{field:'price',message:'Prix illisible'}]}}/>)).toContain('avant enrichissement');
 expect(renderToStaticMarkup(<ProductImportIssues customfields={{_importIssues:[]}}/>)).toBe('');
});
