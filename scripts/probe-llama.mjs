import {extractEmail} from '../server/automation/extract.mjs';

const now=Date.parse('2026-09-12T16:00:00-04:00');
const result=await extractEmail({
 llamaUrl:process.env.LLAMA_CPP_URL||'http://127.0.0.1:11435',
 llamaModel:process.env.LLAMA_CPP_MODEL||'qwen3-4b-q4_k_m',
 aiTimeout:180
},{
 from:'office@example.invalid',
 subject:'School closure',
 text:'North Upper School will be closed on September 14, 2026.',
 receivedAt:now,dateHeaderAt:now,authenticated:true,warnings:[]
},{grade:'10',trips:[],courses:[]});

const closure=result.changes.find(change=>change.action==='close_school'&&change.date==='2026-09-14');
if(!result.relevant||!closure)throw new Error('The model did not return the expected constrained closure extraction');
console.log(JSON.stringify({relevant:result.relevant,action:closure.action,date:closure.date}));
