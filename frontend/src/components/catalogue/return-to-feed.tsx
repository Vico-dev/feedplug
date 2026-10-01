"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getFeedReturnHref } from "@/lib/feed-return";

function subscribe(callback:()=>void) {
  window.addEventListener("popstate", callback);
  return ()=>window.removeEventListener("popstate", callback);
}
const snapshot = ()=>window.location.search;
const serverSnapshot = ()=>"";

export function ReturnToFeed({localePrefix, editing = false, busy = false}: {localePrefix:string; editing?:boolean; busy?:boolean}) {
  const search = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const href = getFeedReturnHref(search, localePrefix);
  const [confirm, setConfirm] = useState(false);
  if (!href) return null;
  return <>
    <Button asChild variant="outline" size="sm" className="h-auto min-h-9 whitespace-normal text-left">
      <Link href={href} aria-disabled={busy} onClick={event=>{
        if (busy) {event.preventDefault(); return;}
        if (editing) {event.preventDefault(); setConfirm(true);}
      }}><ArrowLeft className="w-4 h-4 mr-2"/>Revenir au flux d’origine</Link>
    </Button>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Quitter la correction du produit ?" description="Les modifications non enregistrées seront perdues. Vous pouvez rester sur cette fiche pour les enregistrer avant de revenir au flux." confirmLabel="Quitter sans enregistrer" cancelLabel="Rester sur le produit" onConfirm={()=>window.location.assign(href)}/>
  </>;
}
