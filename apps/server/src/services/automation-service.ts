import { DomainError } from "@kboard/shared";
import type { Clock } from "../infra/clock.js";
import type { ProjectDbRepo } from "../repos/project-db.js";
import { AutomationRepo, type AutomationRule, type RuleAction, type RuleTrigger } from "../repos/automation-repo.js";
export type { AutomationRule, RuleAction, RuleTrigger };
export class AutomationService {
 public constructor(private readonly projects:ProjectDbRepo,private readonly repo:AutomationRepo,private readonly clock:Clock){}
 public list(pid:string):AutomationRule[]{return this.projects.transaction(pid,db=>this.repo.list(db));}
 public create(pid:string,input:{name:string;trigger:RuleTrigger;condition?:AutomationRule["condition"];actions:RuleAction[];enabled?:boolean;position?:number}):AutomationRule{validate(input);return this.projects.transaction(pid,db=>this.repo.create(db,{name:input.name,trigger:input.trigger,condition:input.condition??{all:[]},actions:input.actions,enabled:input.enabled??true,position:input.position??0},this.clock.now().toISOString()));}
 public patch(pid:string,id:string,changes:Partial<Omit<AutomationRule,"id">>):AutomationRule{if(changes.actions&&changes.actions.length>3)throw invalid("actions");return this.projects.transaction(pid,db=>this.repo.update(db,id,changes,this.clock.now().toISOString()));}
 public delete(pid:string,id:string):void{this.projects.transaction(pid,db=>this.repo.delete(db,id));}
}
function validate(v:{name:string;trigger:RuleTrigger;condition?:AutomationRule["condition"];actions:RuleAction[]}):void{if(!v.name.trim()||!["item.created","item.status_changed","item.field_changed"].includes(v.trigger)||v.actions.length>3)throw invalid("body");for(const a of v.actions)if(!["set_priority","set_severity","set_field","add_label","comment"].includes(a.type))throw invalid("actions");if(v.condition&&!Array.isArray(v.condition.all))throw invalid("condition");}
function invalid(field:string):DomainError{return new DomainError("VALIDATION_FAILED","自动化规则无效",{field});}
