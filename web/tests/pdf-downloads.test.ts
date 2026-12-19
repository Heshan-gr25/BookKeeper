import { afterEach, describe, expect, it, vi } from "vitest";
import { pdfFilename, savePDF, preparePDFDownload, chooseBookkeeperFolder, clearBookkeeperFolder } from "../lib/pdf-downloads";
afterEach(async () => { await clearBookkeeperFolder(); vi.unstubAllGlobals(); });
function folder(name="Downloads") {
 const write=vi.fn(),close=vi.fn();
 const getFileHandle=vi.fn(async (_name:string,options:{create:boolean}) => {
  if(!options.create) throw new DOMException("missing","NotFoundError");
  return {createWritable:async()=>({write,close})};
 });
 const child={name:"Bookkeeper",getFileHandle};
 const getDirectoryHandle=vi.fn().mockResolvedValue(child);
 const selected=name==="Bookkeeper" ? {...child,getDirectoryHandle} : {name,getDirectoryHandle};
 const picker=vi.fn().mockResolvedValue(selected);
 vi.stubGlobal("window",{showDirectoryPicker:picker});
 return {write,close,getFileHandle,getDirectoryHandle,picker};
}
describe("PDF downloads",()=>{
 it("uses date, branch, document and reference without UUID clutter",()=>{
  expect(pdfFilename("voucher","START","e134c902-1234",{date:"2026-12-18",workspace:"Colombo / Main",book:"cash"})).toBe("2026-12-18_Colombo-Main_Cash-Voucher_START.pdf");
  expect(pdfFilename("invoice","INV/2026/0042","id",{date:"2026-12-18",workspace:"Main"})).toBe("2026-12-18_Main_Invoice_INV-2026-0042.pdf");
  expect(pdfFilename("voucher","","e134c902-1234")).toBe("Voucher_Entry-e134c902.pdf");
 });
 it("the first download creates Bookkeeper before the PDF is saved",async()=>{
  const f=folder();
  const destination=await preparePDFDownload();
  expect(f.picker).toHaveBeenCalledOnce();
  expect(f.getDirectoryHandle).toHaveBeenCalledWith("Bookkeeper",{create:true});
  const blob=new Blob(["%PDF-test"],{type:"application/pdf"});
  expect(await savePDF(blob,"Invoice_INV-1.pdf",destination)).toBe("Saved to Bookkeeper/Invoice_INV-1.pdf.");
  expect(f.write).toHaveBeenCalledWith(blob);expect(f.close).toHaveBeenCalled();
 });
 it("does not nest Bookkeeper when that folder is selected",async()=>{
  const f=folder("Bookkeeper");await chooseBookkeeperFolder();
  expect(f.getDirectoryHandle).not.toHaveBeenCalled();
 });
 it("numbers repeated downloads without replacing existing files",async()=>{
  const f=folder();await chooseBookkeeperFolder();
  f.getFileHandle.mockImplementation(async(name,options)=>{
   if(!options.create && name!=="Invoice_INV-1 (3).pdf") return {createWritable:async()=>({write:f.write,close:f.close})};
   if(!options.create) throw new DOMException("missing","NotFoundError");
   return {createWritable:async()=>({write:f.write,close:f.close})};
  });
  expect(await savePDF(new Blob(),"Invoice_INV-1.pdf")).toBe("Saved to Bookkeeper/Invoice_INV-1 (3).pdf.");
  expect(f.getFileHandle).toHaveBeenLastCalledWith("Invoice_INV-1 (3).pdf",{create:true});
 });
 it("cancelling the folder picker cancels the download",async()=>{
  const f=folder();f.picker.mockRejectedValue(new DOMException("cancelled","AbortError"));
  await expect(preparePDFDownload()).rejects.toMatchObject({name:"AbortError"});
  expect(f.write).not.toHaveBeenCalled();
 });
 it("does not offer a directory picker inside an embedded browser",async()=>{
  const picker=vi.fn();
  vi.stubGlobal("window",{top:{},self:{},showDirectoryPicker:picker});
  expect(await preparePDFDownload()).toEqual({directory:null});
  expect(picker).not.toHaveBeenCalled();
 });
 it("creates the folder even if browser storage is blocked",async()=>{
  vi.stubGlobal("indexedDB",{open:()=>{throw new DOMException("Blocked","SecurityError");}});
  const f=folder();await chooseBookkeeperFolder();
  expect(f.getDirectoryHandle).toHaveBeenCalledWith("Bookkeeper",{create:true});
 });
 it("surfaces folder permission failures",async()=>{
  const f=folder();await chooseBookkeeperFolder();
  f.getFileHandle.mockRejectedValue(new DOMException("Permission denied","NotAllowedError"));
  await expect(savePDF(new Blob(),"Invoice.pdf")).rejects.toThrow("Permission denied");
 });
});

describe("remembered folder",()=>{
 it("restores a stored handle and requests permission again before use",async()=>{
  let stored:unknown;
  vi.stubGlobal("indexedDB",{
   open:()=>{
    const opening:Record<string,any>={};
    queueMicrotask(()=>{
     opening.result={close:vi.fn(),transaction:()=>{
      const tx:Record<string,any>={};
      const operation=(value:unknown,read:boolean)=>{
       const request:Record<string,any>={};
       queueMicrotask(()=>{if(read)request.result=stored;else stored=value;request.onsuccess?.();queueMicrotask(()=>tx.oncomplete?.());});
       return request;
      };
      tx.objectStore=()=>({put:(value:unknown)=>operation(value,false),get:()=>operation(undefined,true),delete:()=>operation(undefined,false)});
      return tx;
     }};
     opening.onsuccess?.();
    });
    return opening;
   }
  });
  const f=folder();
  const requestPermission=vi.fn().mockResolvedValue("granted");
  const target={name:"Bookkeeper",getFileHandle:f.getFileHandle,queryPermission:vi.fn().mockResolvedValue("prompt"),requestPermission};
  f.getDirectoryHandle.mockResolvedValue(target);
  await chooseBookkeeperFolder();
  vi.resetModules();
  const fresh=await import("../lib/pdf-downloads");
  await fresh.restoreBookkeeperFolder();
  expect(fresh.hasPDFFolder()).toBe(true);
  await fresh.preparePDFDownload();
  expect(requestPermission).toHaveBeenCalledWith({mode:"readwrite"});
  expect(f.picker).toHaveBeenCalledOnce();
 });
});
