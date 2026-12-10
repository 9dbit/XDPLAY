import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {args,persist} from './client.mjs';
import {verifyEvidenceBundle} from '../provider-dashboard/lib/release-evidence.mjs';
export * from '../provider-dashboard/lib/release-evidence.mjs';
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const a=args();const result=verifyEvidenceBundle(JSON.parse(readFileSync(a.bundle,'utf8')),{registry:JSON.parse(readFileSync(a.registry,'utf8')),evidenceRoot:a['evidence-root'],expectedTarget:JSON.parse(readFileSync(a.target,'utf8'))});if(a.report)persist(a.report,result);console.log(JSON.stringify(result,null,2));process.exitCode=result.ready?0:1;}catch(e){console.error('Evidence verification failed: '+e.message);process.exitCode=2;}}
