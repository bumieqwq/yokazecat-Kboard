import type {FastifyInstance} from "fastify";
import {DomainError} from "@kboard/shared";
import type {BulkService,BulkAction} from "../../services/bulk-service.js";
export function registerBulkRoutes(app:FastifyInstance,s:BulkService):void{app.post<{Params:{pid:string}}>("/api/v1/projects/:pid/items/bulk",async r=>{const b=obj(r.body);if(!Array.isArray(b.keys)||!b.keys.every(k=>typeof k==="string")||typeof b.action!=="string"||!b.payload||typeof b.payload!=="object"||Array.isArray(b.payload))throw invalid();if(!["set_priority","set_severity","set_field","add_label"].includes(b.action))throw invalid();return s.run(r.params.pid,{keys:b.keys as string[],action:b.action as BulkAction,payload:b.payload as Record<string,unknown>,...(typeof b.dry_run==="boolean"?{dry_run:b.dry_run}:{})});});}
function obj(v:unknown):Record<string,unknown>{if(typeof v!=="object"||v===null||Array.isArray(v))throw invalid();return v as Record<string,unknown>;}
function invalid():DomainError{return new DomainError("VALIDATION_FAILED","请求参数无效",{field:"body"});}
