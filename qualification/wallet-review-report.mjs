// Engineering evidence for the staff inbox. Project logs receive only the
// case outcomes, revision pins and numeric reconciliation totals.
export function walletReviewReport(report){
 const restart=report.cases.find(c=>c.name==='process_restart_preserves_committed_receipts_and_replay')?.restart;
 const ledger=report.cases.find(c=>c.name==='authoritative_ledger_reconciliation')?.reconciliation;
 if(report.status!=='PASS'||!restart||!ledger)return null;
 return {schema_version:1,classification:report.classification,environment:report.environment,external_operator_certified:false,
  run_id:report.run_id,started_at:report.started_at,finished_at:report.finished_at,status:report.status,
  runner:{source_commit:report.runner.source_commit,deployment_id:report.runner.deployment_id,location:report.runner.location,step_id:report.runner.step_id,
   wallet:report.runner.source_snapshot.wallet,core:report.runner.source_snapshot.core},
  cases:report.cases.map(({name,status})=>({name,status})),
  restart:{deployment_id:restart.deployment_id,source_commit:restart.source_commit,requested_at:restart.requested_at,observed_at:restart.observed_at,
   process_boot_id_before:restart.process_boot_id_before,process_boot_id_after:restart.process_boot_id_after},
  ledger:{status:ledger.status,accounts:ledger.accounts,transactions:ledger.transactions,ledger_entries:ledger.ledger_entries,errors:ledger.errors?.length}};
}
