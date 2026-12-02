import {DomainError,type ItemKind} from "@kboard/shared";
import type {Clock} from "../infra/clock.js";
import type {TemplateRepo,ItemTemplate} from "../repos/template-repo.js";
import type {ItemService} from "./item-service.js";
import type {CollaborationService} from "./collaboration-service.js";
export class TemplateService{
 public constructor(private readonly templates:TemplateRepo,private readonly items:ItemService,private readonly collaboration:CollaborationService,private readonly clock:Clock){}
 public list(pid:string):ItemTemplate[]{return this.templates.list(pid);}
 public create(pid:string,v:{name:string;kind?:ItemKind;titlePattern?:string;body?:string;fieldValues?:Record<string,unknown>;labelNames?:string[]}):ItemTemplate{if(!v.name.trim())throw invalid("name");return this.templates.create(pid,{name:v.name,kind:v.kind??"task",titlePattern:v.titlePattern??"",body:v.body??"",fieldValues:v.fieldValues??{},labelNames:v.labelNames??[]},this.clock.now().toISOString());}
 public delete(pid:string,id:string):void{if(!this.templates.delete(pid,id))throw new DomainError("TEMPLATE_NOT_FOUND","条目模板不存在",{field:"id"});}
 public createItem(pid:string,id:string){const t=this.templates.get(pid,id);if(!t)throw new DomainError("TEMPLATE_NOT_FOUND","条目模板不存在",{field:"templateId"});const item=this.items.create(pid,{title:t.titlePattern||t.name,body:t.body,kind:t.kind as ItemKind});let result=item;if(Object.keys(t.fieldValues).length)result=this.items.patch(pid,item.key,{version:item.version,fields:t.fieldValues});for(const name of t.labelNames){let label=this.collaboration.listLabels(pid).find(v=>v.name.toLowerCase()===name.toLowerCase());if(!label)label=this.collaboration.createLabel(pid,name,"#808080");this.collaboration.attachLabel(pid,item.key,label.id,"attach");}return this.items.getDetail(pid,result.key);}
}
function invalid(field:string):DomainError{return new DomainError("VALIDATION_FAILED","模板参数无效",{field});}
