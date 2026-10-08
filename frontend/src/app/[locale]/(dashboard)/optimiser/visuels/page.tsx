"use client";
import { Suspense } from 'react';
import { VisualWorkshop } from '@/components/visuals/visual-workshop';
export default function VisualWorkshopPage() {
  return <Suspense fallback={<p>Chargement de l’atelier…</p>}><VisualWorkshop /></Suspense>;
}
