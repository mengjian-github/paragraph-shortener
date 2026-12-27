"use client";
import {useCallback, useEffect, useRef, useState} from "react";
import {usePlan, currentTerms, paidTerms, type PaidTerms} from "@/components/site/SiteChrome";
import {shorten,countWords,type TargetMode} from "@/lib/shorten";
import contentJson from "@/content/home.json";
import siteConfigJson from "@/lib/site-config.json";
import { uiStringsFor } from "@/lib/ui-strings";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Prose } from "@/components/site/Prose";
import ShortenerTool from "./ShortenerTool";
import type { SiteConfig } from "@/lib/site-config";

const siteConfig = siteConfigJson as unknown as { language: string };
const t = uiStringsFor(siteConfig.language ?? "en");

type Section = {
  id: string;
  title: string;
  body: string;
  items?: Array<{ title: string; body: string }>;
  steps?: Array<{ title: string; body: string }>;
  faq?: Array<{ question: string; answer: string }>;
};

const home = contentJson as unknown as {
  h1: string;
  heroText: string;
  sections: Section[];
  faq?: Section["faq"];
};
const homeRoute = (siteConfigJson as unknown as {routes?: Array<{path: string; lastModified?: string}>}).routes?.find((r) => r.path === "/");
const lastUpdated = homeRoute?.lastModified;

export default function HomePage() {
  const [lede, ...rest] = home.heroText.split(/(?<=\.)\s+/);
  return (
    <>
      <SiteHeader config={siteConfigJson as unknown as SiteConfig} />
      <main id="main">
        <div className="ps-hero-field">
          <div className="ps-hero-inner">
            <h1 className="ps-hero-title">{home.h1}</h1>
            <p className="ps-hero-lede">{lede}</p>
            <ShortenerTool t={t} />
          </div>
        </div>
        <div className="ps-body">
          <BatchTools />
          <p className="ps-intro">{rest.join(" ")}</p>
          {home.sections.map((section) => (
            <section key={section.id} id={section.id} className="ps-section">
              <h2>{section.title}</h2>
              <Prose text={section.body} />
              {section.steps ? (
                <ol className="ps-steps">
                  {section.steps.map((step) => (
                    <li key={step.title}>
                      <h3>{step.title}</h3>
                      <Prose text={step.body} />
                    </li>
                  ))}
                </ol>
              ) : null}
              {section.items ? (
                <ul className="ps-items">
                  {section.items.map((item) => (
                    <li key={item.title}>
                      <h3>{item.title}</h3>
                      <Prose text={item.body} />
                    </li>
                  ))}
                </ul>
              ) : null}
              {section.id === "faq" && home.faq ? (
                <div className="ps-faq">
                  {home.faq.map((item) => (
                    <details key={item.question}>
                      <summary>{item.question}</summary>
                      <Prose text={item.answer} />
                    </details>
                  ))}
                </div>
              ) : null}
            </section>
          ))}
          <p className="ps-related">
            Working on a single sentence? The{" "}
            <a href="/sentence-shortener/">sentence shortener</a> cuts one
            sentence to an exact word or character count with the same
            review-and-restore proof.
          </p>
          {lastUpdated ? (
            <p className="ps-updated">
              Last updated{" "}
              <time dateTime={lastUpdated}>
                {new Date(lastUpdated + "T00:00:00Z").toLocaleDateString("en-GB", {day: "numeric", month: "long", year: "numeric", timeZone: "UTC"})}
              </time>.
            </p>
          ) : null}
        </div>
      </main>
      <SiteFooter config={siteConfigJson as unknown as SiteConfig} />
    </>
  );
}

type Rule={id:number;original:string;replacement:string};
type Product={name:string;text:string;notes:string};
type Saved={key:string;account:string;created:number;expires:number;files:Product[]};
const day=86400000;

function label(t:PaidTerms) {return t.tier==="studio"?"Studio":"Pro";}
function msg(e:unknown) {return e instanceof Error ? e.message : "Check your selection and try again.";}
async function recentAccess(t:PaidTerms) {
  const v=await currentTerms().catch(()=>null);
  if(!paidTerms(v)||v.account!==t.account||v.tier!==t.tier)throw new Error("Your plan or account changed. Refresh before using this workspace.");
}
async function phrases(t:PaidTerms, path="", body?:{original:string;replacement:string}):Promise<Rule[]> {
  const r=await fetch("/api/tools/phrases"+path,{
    method:body?"POST":path?"DELETE":"GET",cache:"no-store",credentials:"same-origin",redirect:"error",
    signal:AbortSignal.timeout(8000),headers:{"content-type":"application/json","x-shortener-account":t.account},
    body:body?JSON.stringify(body):undefined
  });
  if(r.status===409)throw new Error("That phrase is already saved or the list is full.");
  if(r.status===400)throw new Error("Use two different phrases of up to 200 characters.");
  if(!r.ok)throw new Error("Could not verify this phrase list. Refresh to check your account.");
  if(body || path) return phrases(t);
  const list=await r.json();
  if(!Array.isArray(list?.phrases))throw new Error("Could not load your phrase list.");
  return list.phrases;
}

// Replace whole phrases once, matching the longest first. Never treat a user's rule as code.
function applyList(text:string,rules:Rule[]) {
  if(!rules.length)return text;
  const byStart=new Map<string, Rule[]>();
  for(const rule of [...rules].sort((a,b)=>b.original.length-a.original.length)){
    const c=rule.original[0];
    if(c)byStart.set(c,[...(byStart.get(c)||[]),rule]);
  }
  const letter=(s:string)=>s!=null && /[\p{L}\p{N}_]/u.test(s);
  let i=0,out="";
  while(i<text.length) {
    const rule=byStart.get(text[i])?.find(({original:s})=>
      text.startsWith(s,i) && !(letter(s[0])&&letter(text[i-1])) && !(letter(s[s.length-1])&&letter(text[i+s.length])));
    if(rule){out+=rule.replacement;i+=rule.original.length;}
    else out+=text[i++];
    if(out.length>Math.max(text.length*4,1000000))throw new Error("These rules expand the text too much. Use shorter replacements.");
  }
  return out;
}
async function nextDocument<T>(studio:boolean,work:()=>T):Promise<T> {
  const scheduler=(globalThis as unknown as {scheduler?:{postTask:<R>(fn:()=>R,options:{priority:string})=>Promise<R>}}).scheduler;
  if(scheduler?.postTask)return scheduler.postTask(work,{priority:studio?"user-blocking":"user-visible"});
  return new Promise<T>((resolve,reject)=>setTimeout(()=>{try{resolve(work());}catch(e){reject(e);}},0));
}
async function historyStore(t:PaidTerms, change?:Saved | "clear" | {remove:string}) {
  const db=await new Promise<IDBDatabase>((ok,no)=>{
    const req=indexedDB.open("ps-local-exports",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("files",{keyPath:"key"});
    req.onerror=()=>no(new Error("Local export storage is unavailable."));
    req.onblocked=()=>no(new Error("Close older tabs to access saved exports."));
    req.onsuccess=()=>ok(req.result);
  });
  try{
    return await new Promise<Saved[]>((ok,no)=>{
      const tx=db.transaction("files","readwrite");
      const store=tx.objectStore("files"),all=store.openCursor(),now=Date.now(),keep:Saved[]=[];
      all.onsuccess=()=>{
        const c=all.result;
        if(!c){
          if(change && change!=="clear" && "files" in change){store.put(change);keep.push(change);}
          return;
        }
        const entry=c.value as Saved;
        const mine=entry.account===t.account;
        const expires=mine?Math.min(entry.expires,entry.created+t.limits.exportRetentionDays*day):entry.expires;
        if(expires<=now || (mine && (change==="clear" || (change && typeof change==="object" && "remove" in change && change.remove===entry.key))))c.delete();
        else if(mine){if(entry.expires!==expires)c.update({...entry,expires});keep.push({...entry,expires});}
        c.continue();
      };
      tx.oncomplete=()=>ok(keep.sort((a,b)=>b.created-a.created));
      tx.onabort=()=>no(new Error("Local storage is unavailable or full. Download the files directly."));
    });
  }finally{db.close();}
}

function BatchTools(){
  const [offer,setOffer]=useState<"batch"|"rules"|"priority"|null>(null);
  const {terms,failed}=usePlan(offer!==null);
  useEffect(()=>{
    const pasted=(e:ClipboardEvent)=>{
      if(e.target instanceof HTMLTextAreaElement&&e.target.id==="ps-source"&&e.target.value.trim())setOffer("batch");
    };
    document.addEventListener("paste",pasted);
    return ()=>document.removeEventListener("paste",pasted);
  },[]);
  return <section id="batch" className="ps-extra" aria-labelledby="batch-title">
    <h2 id="batch-title">{paidTerms(terms)?label(terms)+" workspace":"Working with more than one document?"}</h2>
    {paidTerms(terms)?<PaidWorkspace key={terms.account+"-"+terms.tier} plan={terms}/>:<>
       <p>Shorten one document at a time for free. All shortening runs on this device.</p>
       <div className="ps-controls">{([["batch","Shorten a batch"],["rules","Save a custom phrase"],["priority","Priority processing"]] as const).map(([id,name])=>
         <button type="button" key={id} aria-expanded={id===offer} aria-controls="ps-upgrade" onClick={()=>setOffer(offer===id?null:id)}>{name}</button>)}</div>
       <div id="ps-upgrade" hidden={!offer}>
         <p>{offer==="batch"?"Work with up to 10 TXT files at a time on Pro, or 30 on Studio.":offer==="rules"?"Use your preferred wording with 200 saved phrases on Pro or 1,000 on Studio.":"Paid batches use your browser’s priority scheduler when available. The free tool runs immediately."}</p>
         <a href={terms?.checkoutReady?"/api/pay/checkout?plan=pro"+(terms.returning?"":"&offer=pro-intro"):"/pricing/"} data-product="pro" data-shipsite-checkout="" data-shipsite-offer={terms?.checkoutReady&&!terms.returning?"pro-intro":undefined} rel="nofollow">{terms?.returning?"Get Pro for $7 a month":"Get Pro for $3.50 the first month, then $7 a month"}</a>{" "}
         {!terms?.checkoutReady?<span role="status">{failed?"Plan details are unavailable.":terms?"New subscriptions are unavailable.":"Checking availability…"}</span>:null}{" "}
         <a href="/pricing/">Compare plans</a>
       </div>
    </>}
  </section>;
}

function PaidWorkspace({plan}:{plan:PaidTerms}) {
  const [rules,setRules]=useState<Rule[]|null>(null);
  const [original,setOriginal]=useState("");
  const [replacement,setReplacement]=useState("");
  const [useRules,setUseRules]=useState(false);
  const [files,setFiles]=useState<File[]>([]);
  const [mode,setMode]=useState<TargetMode>("percent");
  const [amount,setAmount]=useState("25");
  const [output,setOutput]=useState<Product[]>([]);
  const [stored,setStored]=useState<Saved[]>([]);
  const [busy,setBusy]=useState(false);
  const [waiting,setWaiting]=useState(false);
  const [status,setStatus]=useState("");
  const [listMessage,setListMessage]=useState("");
  const [historyNote,setHistoryNote]=useState("");
  const [stale,setStale]=useState(false);
  const stamp=useRef(0);
  const live=useRef(true);
  const {batchLimit,phraseLimit,exportRetentionDays}=plan.limits;
  const invalidate=useCallback(()=>{
    ++stamp.current; setOutput([]); setBusy(false); setStatus("");
  },[]);
  const revoke=useCallback(()=>{
    if(!live.current)return;
    invalidate();setStored([]);setRules(null);setStale(true);setOriginal("");setReplacement("");setFiles([]);
  },[invalidate]);
  const confirm=useCallback(async()=>{
    try{await recentAccess(plan);}catch(error){revoke();throw error;}
  },[plan,revoke]);
  useEffect(()=>{
    live.current=true;
    return ()=>{live.current=false;++stamp.current;};
  },[]);
  useEffect(()=>{
    let ok=true;
    phrases(plan).then(items=>{if(ok)setRules(items)},()=>{if(ok)setListMessage("Saved phrases could not be loaded. You can still shorten without them.")});
    historyStore(plan).then(rows=>{if(ok)setStored(rows)},()=>{if(ok)setHistoryNote("Local history is unavailable in this browser.")});
    return ()=>{ok=false};
  },[plan.account,plan.tier]);
  useEffect(()=>{
    if(!stored.length)return;
    const expires=Math.min(...stored.map(item=>item.expires));
    const timer=setTimeout(()=>historyStore(plan).then(setStored,()=>setStored([])),Math.max(100,Math.min(86400000,expires-Date.now()+10)));
    return ()=>clearTimeout(timer);
  },[stored,plan]);
  const choose=(items:File[])=>{
    invalidate();setFiles(items);
    if(items.length>batchLimit)setStatus("Choose up to "+batchLimit+" files. No documents were processed.");
    else if(items.some(f=>!/[.]txt$/i.test(f.name)))setStatus("Choose only plain text files ending in .txt.");
  };
  async function updateRule(id?:number){
    if(waiting)return;
    invalidate();setWaiting(true);setListMessage("");
    try {
      await confirm();
      if(!live.current)return;
      const v=await phrases(plan,id?"/"+id:"",id?undefined:{original,replacement});
      if(!live.current)return;
      setRules(v);
      if(!v.length)setUseRules(false);
      if(!id){setOriginal("");setReplacement("");setUseRules(true);}
      setListMessage(id?"Phrase removed.":"Phrase saved.");
    } catch(e){setListMessage(msg(e));}finally{setWaiting(false);}
  }
  async function run(){
    invalidate();
    if(!files.length||files.length>batchLimit||files.some(f=>!/[.]txt$/i.test(f.name)))return choose(files);
    const n=Number(amount);
    if(!Number.isSafeInteger(n)||n<1||(mode==="percent"&&n>99))return setStatus("Enter a positive whole number"+(mode==="percent"?" below 100.":"."));
    if(useRules && (!rules || rules.length>phraseLimit))return setStatus("Trim your saved phrase list to the plan limit or turn it off.");
    const at=stamp.current, next:Product[]=[];
    setBusy(true);
    try {
      await confirm();
      for(const [i,file] of files.entries()){
        if(at!==stamp.current)return;
        setStatus("Shortening "+(i+1)+" of "+files.length+" locally…");
        let text="";
        try{text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());}
        catch{throw new Error("Could not open "+file.name+". Choose a UTF-8 text file.");}
        if(!text.trim()||text.includes("\0"))throw new Error("Check "+file.name+" for empty or unreadable text.");
        if(at!==stamp.current)return;
        const compress=()=>shorten(useRules?applyList(text,rules??[]):text,mode,n);
        const r=await nextDocument(plan.tier==="studio",compress);
        if(!r.clean.trim())throw new Error("No usable text in "+file.name+".");
        const gap=r.targetReached?"within target":r.gapWords? r.gapWords+" words over target" :r.gapChars+" characters over target";
        const stem=file.name.replace(/[.]txt$/i,"").replace(/[^\p{L}\p{N} ._-]/gu,"_").slice(0,80);
        next.push({name:String(i+1).padStart(2,"0")+"-"+(stem||"document")+"-short.txt",text:r.clean,notes:countWords(text)+" → "+r.resultWords+" words · "+gap});
      }
      if(at!==stamp.current)return;
      await confirm();
      if(at===stamp.current){setOutput(next);setStatus(next.length+" ready. Review the results below.");}
    } catch(err){if(at===stamp.current)setStatus(msg(err));}
    finally{if(at===stamp.current)setBusy(false);}
  }
  async function deliver(selected:Product[],saved?:Saved) {
    const at=stamp.current;
    const valid=()=>live.current&&at===stamp.current&&(!saved||saved.expires>Date.now());
    try{
      if(!selected.length||selected.length>batchLimit)return;
      await confirm();
      if(!valid())return;
      let blob:Blob, name:string;
      if(selected.length===1){
        name=selected[0].name;blob=new Blob([selected[0].text],{type:"text/plain;charset=UTF-8"});
      } else {
        const {zipSync,strToU8}=await import("fflate");
        if(!valid())return;
        const entries: Record<string,Uint8Array>=Object.create(null);
        for(const v of selected){
          if(!/^\d+-[^/\\]+-short\.txt$/.test(v.name))throw new Error("Check the export name.");
          entries[v.name]=strToU8(v.text);
        }
        name="shortened-documents.zip";blob=new Blob([new Uint8Array(zipSync(entries))],{type:"application/zip"});
      }
      if(!valid())return;
      const a=document.createElement("a"),url=URL.createObjectURL(blob);
      a.href=url;a.download=name;a.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(error){if(valid())setStatus(msg(error));}
  }
  async function archive(change:"save"|"clear"|{remove:string}){
    const at=stamp.current;
    try {
      await confirm();
      if(at!==stamp.current)return;
      if(change==="save" && !output.length)return;
      const now=Date.now();
      const rows=await historyStore(plan,change==="save"?{key:crypto.randomUUID(),account:plan.account,created:now,expires:now+exportRetentionDays*day,files:output}:change);
      if(live.current){setStored(rows);setHistoryNote(change==="save"?"Saved on this device.":"History updated.");}
    }catch{setHistoryNote("Local history is unavailable. Download your files directly.");}
  }
  if(stale)return <p role="alert">Your plan or account changed. <button type="button" onClick={()=>window.location.reload()}>Refresh the page</button> before using this workspace.</p>;
  return <>
    <p>Shorten up to {batchLimit} TXT files at once. Documents stay on your device.</p>
    <div className="ps-controls">
      <label className="ps-file-open">
        <span>Choose TXT files</span>
        <input type="file" data-batch-input="" accept=".txt,text/plain" multiple
          onChange={e=>{choose(Array.from(e.currentTarget.files??[]));e.currentTarget.value="";}}/>
      </label>
      {files.length>0&&<button type="button" onClick={()=>choose([])}>Clear files</button>}
    </div>
    {files.length>0&&<p>{files.length} selected · {files.map(f=>f.name).join(", ")}</p>}
    <div className="ps-fields">
      <label>Batch target<select value={mode} onChange={e=>{invalidate();setMode(e.currentTarget.value as TargetMode);}}>
        <option value="percent">Reduce by %</option><option value="words">Word limit</option><option value="characters">Character limit</option>
      </select></label>
      <label>Amount<input type="number" min="1" max={mode==="percent"?99:undefined} value={amount} onChange={e=>{invalidate();setAmount(e.currentTarget.value);}}/></label>
    </div>
    <details>
      <summary>Custom phrases · {rules?.length??0} of {phraseLimit}</summary>
      <p>Saved pairs are tied to this account. Only these pairs are sent to the site. Matching is case-sensitive.</p>
      <div className="ps-fields">
        <label>Find phrase<input type="text" maxLength={200} value={original} onChange={e=>setOriginal(e.target.value)}/></label>
        <label>Use instead<input type="text" maxLength={200} value={replacement} onChange={e=>setReplacement(e.target.value)}/></label>
      </div>
      <button type="button" onClick={()=>updateRule()} disabled={!rules||waiting||!original.trim()||!replacement.trim()||rules.length>=phraseLimit}>Save phrase</button>
      <p role="status">{listMessage}</p>
      {!!rules?.length&&<ul className="ps-scroll">{rules.map(r=><li key={r.id}><span>{r.original} → {r.replacement}</span>
        <button type="button" disabled={waiting} onClick={()=>updateRule(r.id)} aria-label={"Remove "+r.original}>Remove</button></li>)}</ul>}
    </details>
    {!!rules?.length&&<label className="ps-inline"><input type="checkbox" checked={useRules} onChange={e=>{invalidate();setUseRules(e.target.checked);}}/>Apply my saved phrases before shortening</label>}
    <div className="ps-controls">
      <button type="button" data-batch-run="" className="primary" onClick={run} disabled={waiting||busy||!files.length||files.length>batchLimit||files.some(f=>!/[.]txt$/i.test(f.name))}>Shorten batch</button>
      {busy&&<button type="button" onClick={invalidate}>Cancel</button>}
    </div>
    <p role="status" data-batch-status="">{status}</p>
    {output.length>0&&<div data-batch-output="">
      <div className="ps-controls">
        {output.length>1&&<button type="button" className="primary" onClick={()=>deliver(output)}>Download all as ZIP</button>}
        <button type="button" onClick={()=>archive("save")}>Save on this device</button>
      </div>
      <ul>{output.map(f=><li key={f.name}><span>{f.name}<br/>{f.notes}</span>
        <button type="button" onClick={()=>deliver([f])}>Download TXT</button></li>)}</ul>
    </div>}
    <details>
      <summary>Local export history · {stored.length}</summary>
      <p>Choose “Save on this device” to keep copies here for {exportRetentionDays} days. Anyone with access to your browser profile could read local data. Clear it before leaving a shared device.</p>
      <ul>{stored.map(row=><li key={row.key}>
        <span>{new Date(row.created).toLocaleString()} · {row.files.length} files</span>
        <button type="button" disabled={row.files.length>batchLimit} onClick={()=>deliver(row.files,row)}>Download saved</button>
        <button type="button" onClick={()=>archive({remove:row.key})}>Delete</button>
      </li>)}</ul>
      {!!stored.length&&<button type="button" onClick={()=>archive("clear")}>Clear history</button>}
    </details>
    <p role="status">{historyNote}</p>
  </>;
}
