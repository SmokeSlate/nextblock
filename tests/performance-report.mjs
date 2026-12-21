const benchmarks={
  all:['Assignments, all',2],
  upcoming:['Assignments, upcoming',4],
  completed:['Assignments, completed',4],
  tasks:['Tasks, first 25 of 500',1],
  schedule:['Weekly schedule',0.5],
  lunch:['Lunch history search, 360 menus',6],
  repeatLunch:['Lunch search after first query',1],
  timed:['Calendar import, 100 timed events',12],
  calendar:['Calendar import, 100 events',6]
};

export function performanceReport(medians,base){
  const lines=[
    '### Performance checks',
    '',
    'Median of 151 runs in ms. Assignment pages show 25 of 1,200 assignments per user.',
    '',
    '| Operation | Base | Current | Change | Budget | Result |',
    '| --- | ---: | ---: | ---: | ---: | --- |'
  ];
  let failed=false;
  for(const [status,[label,budget]] of Object.entries(benchmarks)){
    const current=medians[status],previous=base?.[status];
    if(!Number.isFinite(current) || (base && !(Number.isFinite(previous) && previous>0))){
      throw new Error('Invalid measurement for '+label);
    }
    const delta=current-previous;
    const regression=base && delta>0.25 && current>previous*1.5;
    const result=current>budget ? 'Over budget' : regression ? 'Regression' : 'Pass';
    if(result!=='Pass')failed=true;
    const change=base ? `${delta>0?'+':''}${(100*delta/previous).toFixed(1)}%` : '-';
    lines.push(`| ${label} | ${previous?.toFixed(3)??'-'} | ${current.toFixed(3)} | ${change} | ${budget} | ${result} |`);
  }
  if(base)lines.push('','A slowdown fails if it exceeds both 50% and 0.25 ms. The budget always applies.');
  return {markdown:lines.join('\n'),failed};
}
