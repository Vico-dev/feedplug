"use client";
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getAvailableFields, getFieldLabel } from '@/lib/catalogue-field-labels';
import { canEditProductField, editableProductKey, setProductField } from '@/lib/product-edit-fields';
import { parseProductCustomFields } from '@/lib/optimized-product-content';
const mainFields = new Set(['id', 'title', 'description', 'descriptionText', 'descriptionHtml', 'link', 'url', 'image_link', 'imageUrl', 'brand', 'sku', 'price', 'currency', 'inventory', 'quantity', 'gtin', 'mpn', 'condition', 'availability', 'google_product_category', 'googleProductCategory', 'product_type', 'productType']);
export function ProductAdditionalFields({ item, draft, isEditing, onChange }: {
  item: Record<string, unknown>; draft: Record<string, unknown>; isEditing: boolean;
  onChange: (draft: Record<string, unknown>) => void;
}) {
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const custom = parseProductCustomFields((isEditing ? draft : item).customfields);
  const keys = Object.keys(custom).filter(key => canEditProductField(key) && !mainFields.has(key) && (custom[key] == null || ['string', 'number', 'boolean'].includes(typeof custom[key])));
  const available = getAvailableFields().filter(field => !mainFields.has(field.key) && !keys.includes(field.key) && canEditProductField(field.key));
  function add() {
    const key = selected === 'custom' ? name.trim() : selected;
    if (!canEditProductField(key) || mainFields.has(editableProductKey(key)) || (key in item && (selected === 'custom' || (item[key] != null && item[key] !== ''))) || key in custom) {
      setError('Choisissez un nom unique, commençant par une lettre, avec des lettres, chiffres ou tirets bas.');
      return;
    }
    onChange(setProductField(draft, key, ''));
    setSelected(''); setName(''); setError('');
  }
  return <details className="mb-5 rounded-xl border border-border" open={isEditing || undefined}>
    <summary className="cursor-pointer px-5 py-4 text-sm font-medium">Champs supplémentaires · {keys.length}</summary>
    <div className="space-y-4 border-t border-border p-5">
      <p className="text-sm text-muted-foreground">Complétez les attributs utiles à vos canaux. Les champs personnalisés doivent être associés au mapping de sortie pour être exportés.</p>
      {keys.length === 0 && <p className="text-sm text-muted-foreground">{isEditing ? 'Choisissez un attribut ci-dessous pour l’ajouter.' : 'Aucun champ supplémentaire. Cliquez sur Modifier pour en ajouter.'}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {keys.map(key => <label key={key} className="space-y-1 text-sm">
          <span className="font-medium">{getFieldLabel(key)}</span>
          {isEditing ? <Input aria-label={getFieldLabel(key)} value={String(custom[key] ?? '')}
            onChange={event => onChange(setProductField(draft, key, event.target.value))} />
            : <span className="block break-words text-muted-foreground">{String(custom[key] ?? '') || 'Non renseigné'}</span>}
        </label>)}
      </div>
      {isEditing && <div className="space-y-2 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Champ à ajouter" value={selected} onChange={event => { setSelected(event.target.value); setError(''); }} className="h-10 max-w-full rounded-md border border-input bg-background px-3 text-sm">
            <option value="" disabled>Choisir un attribut</option>
            {available.map(field => <option key={field.key} value={field.key}>{field.label}</option>)}
            <option value="custom">Champ personnalisé</option>
          </select>
          {selected === 'custom' && <Input aria-label="Nom du champ personnalisé" placeholder="ex. collection" value={name} onChange={event => setName(event.target.value)} className="w-52" />}
          <Button type="button" variant="outline" onClick={add} disabled={!selected}>Ajouter le champ</Button>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <p className="text-xs text-muted-foreground">L’ajout sera sauvegardé avec le bouton Enregistrer de la fiche.</p>
      </div>}
    </div>
  </details>;
}
