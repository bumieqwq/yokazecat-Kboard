import { DomainError } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import { FieldRepo, type CustomField, type FieldType } from "../repos/field-repo.js";
export class FieldService {
  public constructor(private readonly repo:FieldRepo,private readonly clock:Clock){}
  public list(projectId:string):CustomField[]{return this.repo.list(projectId);}
  public create(projectId:string,input:{key:string;name:string;type:FieldType;options?:string[];required?:boolean;position?:number}):CustomField { if(!/^[a-z][a-z0-9_]{0,31}$/.test(input.key)) throw new DomainError("VALIDATION_FAILED","字段 key 格式无效",{field:"key"}); const options=input.options??[]; if(input.type==="select"&&(options.length<1||options.length>50||options.some(v=>!v.trim()))) throw new DomainError("VALIDATION_FAILED","单选字段需有 1–50 个非空选项",{field:"options"}); return this.repo.create(projectId,{key:input.key,name:input.name,type:input.type,options,required:input.required??false,position:input.position??0},this.clock.now().toISOString()); }
  public patch(projectId:string,id:string,changes:Partial<{name:string;type:FieldType;options:string[];required:boolean;position:number}>):CustomField { const current=this.repo.list(projectId).find(f=>f.id===id); const type=changes.type??current?.type; const options=changes.options??current?.options; if(type==="select"&&(!options||options.length<1||options.length>50||options.some(v=>!v.trim()))) throw new DomainError("VALIDATION_FAILED","单选字段需有 1–50 个非空选项",{field:"options"}); return this.repo.patch(projectId,id,changes); }
  public delete(projectId:string,id:string):void{this.repo.delete(projectId,id);}
}
