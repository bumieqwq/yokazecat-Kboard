import {randomUUID} from "node:crypto";
import {DomainError} from "@kboard/shared";
import type {ProjectDbRepo} from "./project-db.js";
export interface ItemTemplate{id:string;name:string;kind:string;titlePattern:string;body:string;fieldValues:Record<string,unknown>;labelNames:string[]}
type Row={id:string;name:string;kind:string;title_pattern:string;body:string;field_values:string;label_names:string};
export class TemplateRepo{
 public constructor(private readonly projects:ProjectDbRepo){}
 public list(pid:string):ItemTemplate[]{return this.projects.transaction(pid,db=>(db.prepare("SELECT * FROM item_templates ORDER BY name").all() as Row[]).map(map));}
 public get(pid:string,id:string):ItemTemplate|undefined{return this.projects.transaction(pid,db=>{const r=db.prepare("SELECT * FROM item_templates WHERE id=?").get(id) as Row|undefined;return r?map(r):undefined;});}
 public create(pid:string,v:Omit<ItemTemplate,"id">,now:string):ItemTemplate{try{return this.projects.transaction(pid,db=>{const id=randomUUID();db.prepare("INSERT INTO item_templates(id,name,kind,title_pattern,body,field_values,label_names,created_at) VALUES(?,?,?,?,?,?,?,?)").run(id,v.name,v.kind,v.titlePattern,v.body,JSON.stringify(v.fieldValues),JSON.stringify(v.labelNames),now);return{id,...v};});}catch(error:unknown){if(typeof error==="object"&&error!==null&&"code"in error&&String(error.code).includes("CONSTRAINT_UNIQUE"))throw new DomainError("TEMPLATE_NAME_TAKEN","模板名称已存在",{field:"name"});throw error;}}
 public delete(pid:string,id:string):boolean{return this.projects.transaction(pid,db=>db.prepare("DELETE FROM item_templates WHERE id=?").run(id).changes>0);}
}
function map(r:Row):ItemTemplate{return{id:r.id,name:r.name,kind:r.kind,titlePattern:r.title_pattern,body:r.body,fieldValues:JSON.parse(r.field_values) as Record<string,unknown>,labelNames:JSON.parse(r.label_names) as string[]};}
