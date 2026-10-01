import React, {act} from "react";
import {createRoot, type Root} from "react-dom/client";
import {beforeEach, afterEach, it, expect, vi} from "vitest";
vi.mock("next/link",()=>({default:(props:React.AnchorHTMLAttributes<HTMLAnchorElement>)=><a {...props}/>}));
vi.mock("@/components/ui/confirm-dialog",()=>({ConfirmDialog:({open,onOpenChange,description}:{open:boolean;onOpenChange:(open:boolean)=>void;description:string})=>open ? <div role="dialog">{description}<button onClick={()=>onOpenChange(false)}>Rester</button></div> : null}));
import {ReturnToFeed} from "./return-to-feed";
let root:Root, container:HTMLDivElement;
beforeEach(()=>{Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});window.history.replaceState({},"","/catalogue/p1?fromFeed=feed-a");container=document.createElement("div");document.body.append(container);root=createRoot(container);});
afterEach(async()=>{await act(async()=>root.unmount());container.remove();window.history.replaceState({},"","/");});
it("preserves the return target after saving and guards unsaved changes",async()=>{
 await act(async()=>root.render(<ReturnToFeed localePrefix="/en" editing/>));
 const click=new MouseEvent("click",{bubbles:true,cancelable:true});
 await act(async()=>{container.querySelector("a")!.dispatchEvent(click);});
 expect(click.defaultPrevented).toBe(true);
 expect(container.querySelector('[role="dialog"]')?.textContent).toContain("non enregistrées");
 await act(async()=>container.querySelector("button")!.click());
 expect(container.querySelector('[role="dialog"]')).toBeNull();
 await act(async()=>root.render(<ReturnToFeed localePrefix="/en" editing={false}/>));
 expect(container.querySelector("a")?.getAttribute("href")).toBe("/en/flux?feed=feed-a");
});
it("blocks leaving while saving and stays hidden without origin context",async()=>{
 await act(async()=>root.render(<ReturnToFeed localePrefix="" busy/>));
 const click=new MouseEvent("click",{bubbles:true,cancelable:true});
 await act(async()=>{container.querySelector("a")!.dispatchEvent(click);});
 expect(click.defaultPrevented).toBe(true);
 expect(container.querySelector('[role="dialog"]')).toBeNull();
 await act(async()=>{window.history.replaceState({},"","/catalogue/p1");window.dispatchEvent(new PopStateEvent("popstate"));});
 expect(container.querySelector("a")).toBeNull();
});
