const budgets={all:2,upcoming:4,completed:4};

export function performanceReport(medians,base){
  const lines=[
    '### Assignment page performance',
    '',
    'Median of 151 reads in ms, 25 rows per page, 1,200 assignments per user.',
    '',
    '| View | Base | Current | Change | Budget | Result |',
    '| --- | ---: | ---: | ---: | ---: | --- |'
  ];
  let failed=false;
  for(const [status,budget] of Object.entries(budgets)){
    const current=medians[status],previous=base?.[status];
    const delta=current-previous;
    const regression=base && delta>0.25 && current>previous*1.5;
    const result=current>budget ? 'Over budget' : regression ? 'Regression' : 'Pass';
    if(result!=='Pass')failed=true;
    const change=base ? `${delta>0?'+':''}${(100*delta/previous).toFixed(1)}%` : '-';
    lines.push(`| ${status} | ${previous?.toFixed(3)??'-'} | ${current.toFixed(3)} | ${change} | ${budget} | ${result} |`);
  }
  if(base)lines.push('','A slowdown fails if it exceeds both 50% and 0.25 ms. The budget always applies.');
  return {markdown:lines.join('\n'),failed};
}
