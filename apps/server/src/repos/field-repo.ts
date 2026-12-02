import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { DomainError } from "@kboard/shared";
import type { ProjectDbRepo } from "./project-db.js";

export type FieldType = "text" | "number" | "select" | "date";
export interface CustomField { id: string; key: string; name: string; type: FieldType; options: string[]; required: boolean; position: number }
type FieldRow = { id: string; key: string; name: string; type: FieldType; options: string; required: number; position: number };

export class FieldRepo {
  public constructor(private readonly projects: ProjectDbRepo) {}
  public list(projectId: string): CustomField[] { return this.projects.transaction(projectId, db => this.listIn(db)); }
  public listIn(db: Database.Database): CustomField[] { return (db.prepare("SELECT id,key,name,type,options,required,position FROM custom_fields ORDER BY position,name").all() as FieldRow[]).map(mapField); }
  public create(projectId: string, input: Omit<CustomField,"id">, now: string): CustomField {
    try { return this.projects.transaction(projectId, db => { const id = randomUUID(); db.prepare("INSERT INTO custom_fields(id,key,name,type,options,required,position,created_at) VALUES(?,?,?,?,?,?,?,?)").run(id,input.key,input.name,input.type,JSON.stringify(input.options),input.required?1:0,input.position,now); return { id, ...input }; }); }
    catch (error: unknown) { if (isUnique(error)) throw new DomainError("FIELD_KEY_TAKEN","字段 key 已存在",{field:"key"}); throw error; }
  }
  public patch(projectId: string, id: string, changes: Partial<Omit<CustomField,"id"|"key">>): CustomField {
    return this.projects.transaction(projectId, db => { const old = db.prepare("SELECT id,key,name,type,options,required,position FROM custom_fields WHERE id=?").get(id) as FieldRow|undefined; if(!old) throw missing(); const next={...mapField(old),...changes}; db.prepare("UPDATE custom_fields SET name=?,type=?,options=?,required=?,position=? WHERE id=?").run(next.name,next.type,JSON.stringify(next.options),next.required?1:0,next.position,id); return next; });
  }
  public delete(projectId: string,id: string): void { this.projects.transaction(projectId,db=>{const result=db.prepare("DELETE FROM custom_fields WHERE id=?").run(id); if(!result.changes) throw missing();}); }
  public values(db: Database.Database,itemId:string): Array<{id:string;key:string;name:string;type:FieldType;value:string|null}> { return db.prepare("SELECT f.id,f.key,f.name,f.type,v.value FROM custom_fields f LEFT JOIN item_field_values v ON v.field_id=f.id AND v.item_id=? ORDER BY f.position,f.name").all(itemId) as Array<{id:string;key:string;name:string;type:FieldType;value:string|null}>; }
  public itemFields(projectId:string,itemId:string):Array<{id:string;key:string;name:string;type:FieldType;value:string|null}>{return this.projects.transaction(projectId,db=>this.values(db,itemId));}
  public saveValues(db: Database.Database,itemId:string,values:Record<string,unknown>,now:string): string[] {
    const changed:string[]=[];
    for(const [key,raw] of Object.entries(values)) { const fieldRow=db.prepare("SELECT id,key,name,type,options,required,position FROM custom_fields WHERE key=?").get(key) as FieldRow|undefined; if(!fieldRow) throw new DomainError("FIELD_NOT_FOUND","字段不存在",{field:key}); const field=mapField(fieldRow); const value=validate(field,raw); const current=db.prepare("SELECT value FROM item_field_values WHERE item_id=? AND field_id=?").get(itemId,field.id) as {value:string|null}|undefined; if(current?.value===value) continue; db.prepare("INSERT INTO item_field_values(item_id,field_id,value,number_value,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(item_id,field_id) DO UPDATE SET value=excluded.value,number_value=excluded.number_value,updated_at=excluded.updated_at").run(itemId,field.id,value,value===null?null:field.type==="number"?Number(value):null,now); changed.push(key); }
    return changed;
  }
}
function mapField(row:FieldRow):CustomField { let options:string[]=[]; try { const parsed:unknown=JSON.parse(row.options); if(Array.isArray(parsed)) options=parsed.filter((v):v is string=>typeof v==="string"); } catch { options=[]; } return {id:row.id,key:row.key,name:row.name,type:row.type,options,required:row.required===1,position:row.position}; }
export function validate(field:CustomField,value:unknown):string|null { if(value===null) return null; if(field.type==="text") {if(typeof value!=="string"||value.length>10000) throw invalid(field.key); return value;} if(field.type==="number") {if(typeof value!=="number"||!Number.isFinite(value)) throw invalid(field.key); return String(value);} if(field.type==="select") {if(typeof value!=="string"||!field.options.includes(value)) throw invalid(field.key); return value;} if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(`${value}T00:00:00Z`))||new Date(`${value}T00:00:00Z`).toISOString().slice(0,10)!==value) throw invalid(field.key); return value; }
function invalid(key:string):DomainError{return new DomainError("FIELD_VALUE_INVALID","字段值无效",{field:key});}
function missing():DomainError{return new DomainError("FIELD_NOT_FOUND","字段不存在",{field:"id"});}
function isUnique(error:unknown):boolean{return typeof error==="object"&&error!==null&&"code" in error&&String(error.code).includes("CONSTRAINT_UNIQUE");}
