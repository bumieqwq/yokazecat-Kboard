import type { FastifyInstance } from "fastify";
import { DomainError } from "@kboard/shared";
import type { FieldService } from "../../services/field-service.js";
export function registerFieldRoutes(app:FastifyInstance,service:FieldService):void {
  app.get<{Params:{pid:string}}>("/api/v1/projects/:pid/fields",async r=>({fields:service.list(r.params.pid)}));
  app.post<{Params:{pid:string}}>("/api/v1/projects/:pid/fields",async(r,reply)=>{const b=object(r.body); return reply.code(201).send({field:service.create(r.params.pid,{key:string(b.key,"key"),name:string(b.name,"name"),type:fieldType(b.type),...(Array.isArray(b.options)?{options:b.options.filter((v):v is string=>typeof v==="string")}:{ }),...(typeof b.required==="boolean"?{required:b.required}:{}),...(typeof b.position==="number"?{position:b.position}:{})})});});
  app.patch<{Params:{pid:string;id:string}}>("/api/v1/projects/:pid/fields/:id",async r=>{const b=object(r.body); return {field:service.patch(r.params.pid,r.params.id,{...(typeof b.name==="string"?{name:b.name}:{}),...(b.type!==undefined?{type:fieldType(b.type)}:{}),...(Array.isArray(b.options)?{options:b.options.filter((v):v is string=>typeof v==="string")}:{ }),...(typeof b.required==="boolean"?{required:b.required}:{}),...(typeof b.position==="number"?{position:b.position}:{})})};});
  app.delete<{Params:{pid:string;id:string}}>("/api/v1/projects/:pid/fields/:id",async r=>{service.delete(r.params.pid,r.params.id);return {deleted:true};});
}
function object(v:unknown):Record<string,unknown>{if(typeof v!=="object"||v===null||Array.isArray(v))throw bad("body");return v as Record<string,unknown>;}
function string(v:unknown,f:string):string{if(typeof v!=="string"||!v.trim())throw bad(f);return v;}
function fieldType(v:unknown):"text"|"number"|"select"|"date"{if(v==="text"||v==="number"||v==="select"||v==="date")return v;throw bad("type");}
function bad(field:string):DomainError{return new DomainError("VALIDATION_FAILED","请求参数无效",{field});}
