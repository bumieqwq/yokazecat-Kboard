import { DomainError } from "@kboard/shared";
import type { ItemService } from "./item-service.js";
import type { CollaborationService } from "./collaboration-service.js";
import type { Actor } from "../types/actor.js";
export type BulkAction="set_priority"|"set_severity"|"set_field"|"add_label";
export class BulkService {
 public constructor(private readonly items:ItemService,private readonly collaboration:CollaborationService){}
 public run(pid:string,input:{keys:string[];action:BulkAction;payload:Record<string,unknown>;dry_run?:boolean},actor:Actor={type:"user"}){
  if(input.keys.length<1||input.keys.length>200)throw new DomainError("VALIDATION_FAILED","批量条目数须为 1–200",{field:"keys"});
  const dry=input.dry_run!==false;const planned:Array<{key:string;before:unknown;after:unknown}>=[];const changed:string[]=[];const failures:Array<{key:string;code:string}> = [];
  for(const key of input.keys){try{const current=this.items.get(pid,key);const before:Record<string,unknown>={priority:current.priority,severity:current.severity};let patch:Record<string,unknown>={};let after:unknown;
   if(input.action==="set_priority"){const v=input.payload.priority;if(typeof v!=="number"||!Number.isInteger(v)||v<0||v>4)throw invalid();patch={priority:v};after={priority:v};}
   else if(input.action==="set_severity"){const v=input.payload.severity;if(typeof v!=="number"||!Number.isInteger(v)||v<1||v>4)throw invalid();patch={severity:v};after={severity:v};}
   else if(input.action==="set_field"){const f=input.payload.field;if(typeof f!=="string")throw invalid();const detail=this.items.getDetail(pid,key);before[f]=detail.fields.find(field=>field.key===f)?.value??null;patch={fields:{[f]:input.payload.value}};after={[f]:input.payload.value};}
   else {const label=input.payload.label;if(typeof label!=="string"||!label.trim())throw invalid();after={label};}
   if(dry){planned.push({key,before,after});continue;}
   if(input.action==="add_label"){const name=input.payload.label as string;let label=this.collaboration.listLabels(pid).find(v=>v.name.toLowerCase()===name.toLowerCase());if(!label)label=this.collaboration.createLabel(pid,name,"#808080",actor);this.collaboration.attachLabel(pid,key,label.id,"attach",actor);}else this.items.patch(pid,key,{...patch,version:current.version},actor);
   changed.push(key);
  }catch(error:unknown){failures.push({key,code:error instanceof DomainError?error.code:"INTERNAL_ERROR"});}}
  return dry?{dry_run:true,planned,failures}:{dry_run:false,changed,failures};
 }
}
function invalid():DomainError{return new DomainError("VALIDATION_FAILED","批量操作参数无效",{field:"payload"});}
