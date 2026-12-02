import type{FastifyInstance}from"fastify";import{DomainError,ITEM_KINDS}from"@kboard/shared";import type{TemplateService}from"../../services/template-service.js";
export function registerTemplateRoutes(app:FastifyInstance,s:TemplateService):void{
 app.get<{Params:{pid:string}}>("/api/v1/projects/:pid/templates",async r=>({templates:s.list(r.params.pid)}));
 app.post<{Params:{pid:string}}>("/api/v1/projects/:pid/templates",async(r,reply)=>{const b=obj(r.body);if(typeof b.name!=="string"||!b.name.trim())throw bad();return reply.code(201).send({template:s.create(r.params.pid,{name:b.name,...(isKind(b.kind)?{kind:b.kind}:{}),...(typeof b.titlePattern==="string"?{titlePattern:b.titlePattern}:{}),...(typeof b.body==="string"?{body:b.body}:{}),...(isRecord(b.fieldValues)?{fieldValues:b.fieldValues}:{}),...(Array.isArray(b.labelNames)&&b.labelNames.every(v=>typeof v==="string")?{labelNames:b.labelNames as string[]}:{})})});});
 app.delete<{Params:{pid:string;id:string}}>("/api/v1/projects/:pid/templates/:id",async r=>{s.delete(r.params.pid,r.params.id);return{deleted:true};});
 app.post<{Params:{pid:string}}>("/api/v1/projects/:pid/items/from-template",async r=>{const b=obj(r.body);if(typeof b.templateId!=="string")throw bad();return{item:s.createItem(r.params.pid,b.templateId)};});
}
function obj(v:unknown):Record<string,unknown>{if(typeof v!=="object"||v===null||Array.isArray(v))throw bad();return v as Record<string,unknown>;}
function isRecord(v:unknown):v is Record<string,unknown>{return typeof v==="object"&&v!==null&&!Array.isArray(v);}
function isKind(v:unknown):v is typeof ITEM_KINDS[number]{return typeof v==="string"&&ITEM_KINDS.includes(v as typeof ITEM_KINDS[number]);}
function bad():DomainError{return new DomainError("VALIDATION_FAILED","请求参数无效",{field:"body"});}
