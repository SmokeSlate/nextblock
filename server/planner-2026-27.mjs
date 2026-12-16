const c=(block,start,end)=>({label:block,start,end,type:'class',block});
const s=(label,start,end,type='other')=>({label,start,end,type});
const advisory=(start='07:45',end='08:00')=>s('Advisory',start,end,'advisory');

function laterMidday(block,last,{classStart='12:05',classEnd='13:05',lunchStart='13:05',lunchEnd='13:30',lastStart='13:40',lastEnd='14:40'}={}){
 return [c(block,classStart,classEnd),s('Lunch',lunchStart,lunchEnd,'lunch'),c(last,lastStart,lastEnd)];
}
function earlierMidday(block,last,{lunchStart='11:55',lunchEnd='12:20',classStart='12:30',classEnd='13:30',lastStart='13:40',lastEnd='14:40'}={}){
 return [s('Lunch',lunchStart,lunchEnd,'lunch'),c(block,classStart,classEnd),c(last,lastStart,lastEnd)];
}
function adjustedAssembly(date,label,blocks,{firstEnd='08:55',secondStart='09:05',secondEnd='09:50',assemblyStart='10:00',assemblyEnd='10:55'}={}){
 const prefix=[advisory(),c(blocks[0],'08:10',firstEnd),c(blocks[1],secondStart,secondEnd),s('Assembly',assemblyStart,assemblyEnd,'assembly'),c(blocks[2],'11:05','11:55')];
 return {date,label,kind:'special',variants:{variant1:[...prefix,...laterMidday(blocks[3],blocks[4])],variant2:[...prefix,...earlierMidday(blocks[3],blocks[4])]}};
}
function adjustedFlex(date,label,blocks){const prefix=[advisory(),c(blocks[0],'08:10','08:55'),c(blocks[1],'09:05','09:50'),s('Flex','10:00','10:55'),c(blocks[2],'11:05','11:55')];return {date,label,kind:'special',variants:{variant1:[...prefix,...laterMidday(blocks[3],blocks[4])],variant2:[...prefix,...earlierMidday(blocks[3],blocks[4])]}};}
function mondayAdvisory(date,blocks){const prefix=[s('Morning Meeting','07:45','08:00','assembly'),c(blocks[0],'08:10','09:10'),c(blocks[1],'09:20','10:20'),advisory('10:30','10:55'),c(blocks[2],'11:05','11:55')];return {date,label:'Advisory replaces Flex',kind:'special',variants:{variant1:[...prefix,...laterMidday(blocks[3],blocks[4])],variant2:[...prefix,...earlierMidday(blocks[3],blocks[4])]}};}
function examReview(date,label,blocks){const prefix=[advisory(),c(blocks[0],'08:10','08:50'),c(blocks[1],'09:00','09:40'),c(blocks[2],'09:50','10:30'),c(blocks[3],'10:40','11:20')];return {date,label,kind:'special',countsForRotation:false,variants:{variant1:[...prefix,c(blocks[4],'11:30','12:10'),s('Lunch','12:10','12:35','lunch'),c(blocks[5],'12:45','13:25'),c(blocks[6],'13:35','14:15')],variant2:[...prefix,s('Lunch','11:20','11:45','lunch'),c(blocks[4],'11:55','12:35'),c(blocks[5],'12:45','13:25'),c(blocks[6],'13:35','14:15')]}};}
const closed=(date,label)=>({date,label,kind:'closed'});
const noRegular=(date,label)=>({date,label,kind:'special',countsForRotation:false,slots:[]});

export const plannerConfig={schoolName:'North Campus',timeZone:'America/New_York',startDate:'2026-09-08',endDate:'2027-06-08',anchorDate:'2026-09-14',anchorIndex:0,verified:true,sourceNote:'2026–27 bell times, grade lunch groups, closures, exams, special schedules, and Day 1 anchor transcribed from the North Campus Daily Planner supplied by the operator on September 11, 2026.',gradeLunchMap:{'9':'variant1','10':'variant1','11':'variant2','12':'variant2'},resourceLinks:[{title:'Google Classroom',url:'https://classroom.google.com/'}]};

// Nov 17 Upper School update changed the subjects. Times come from the printed planner.
export const midterms=[
 ['2027-01-12','History','Modern Languages & Classics'],
 ['2027-01-13','English','Conflicts'],
 ['2027-01-14','Math','Computer Science'],
 ['2027-01-15','Science','Conflicts']
].map(([date,am,pm])=>{
 const friday=date==='2027-01-15';
 const midterms=[{label:am,time:'9:00 AM'},{label:pm,time:friday?'1:00–3:00 PM':'1:00 PM'}];
 const summary=midterms.map(({label,time})=>label+(time.includes('–')?' from ':' at ')+time.toLowerCase()).join(', ');
 return {date,summary,midterms};
});

export const plannerExceptions=[
 {date:'2026-09-08',label:'Opening Ceremony',kind:'special',countsForRotation:false,slots:[s('All-School Assembly at North Campus','08:15','09:45','assembly'),advisory('09:45','10:00'),s('Class meetings','10:00','10:20'),c('A','10:30','10:50'),c('B','11:00','11:20'),c('C','11:30','11:50'),c('D','12:00','12:20'),s('Lunch','12:30','13:20','lunch'),c('E','13:30','13:50'),c('F','14:00','14:20'),c('G','14:30','14:50')]},
 {date:'2026-09-09',label:'All Periods A–G · delayed opening',kind:'special',countsForRotation:false,variants:{variant1:[c('A','09:10','09:40'),c('B','09:50','10:20'),c('C','10:30','11:00'),c('D','11:10','11:40'),s('Lunch','11:40','12:10','lunch'),c('E','12:20','12:50'),c('F','13:00','13:30'),c('G','13:40','14:10')],variant2:[c('A','09:10','09:40'),c('B','09:50','10:20'),c('C','10:30','11:00'),s('Lunch','11:00','11:30','lunch'),c('D','11:40','12:10'),c('E','12:20','12:50'),c('F','13:00','13:30'),c('G','13:40','14:10')]}},
 noRegular('2026-09-10','Upper School trips · no regular classes'),noRegular('2026-09-11','Upper School trips · no regular classes'),
 adjustedAssembly('2026-09-17','Clubs Assembly · adjusted schedule',['B','C','D','E','F'],{firstEnd:'09:00',secondStart:'09:10',secondEnd:'10:00',assemblyStart:'10:10'}),
 closed('2026-09-21','Yom Kippur · no school'),
 adjustedAssembly('2026-10-01','Adjusted assembly schedule',['E','F','G','A','B']),closed('2026-10-12','Columbus Day · no school'),adjustedAssembly('2026-10-13','Adjusted assembly schedule',['E','F','G','A','B']),
 {date:'2026-10-16',label:'Homecoming Friday · no C block',kind:'special',omittedBlocks:['C']},
 {date:'2026-10-30',label:'Upper School Arts Assembly',kind:'special',variants:{variant1:[s('North / South Arts Assembly','08:10','09:30','assembly'),c('G','09:45','10:25'),c('A','10:35','11:15'),c('B','11:25','12:05'),c('C','12:10','13:00'),s('Lunch','13:00','13:30','lunch'),c('D','13:30','14:10')],variant2:[s('North / South Arts Assembly','08:10','09:30','assembly'),c('G','09:45','10:25'),c('A','10:35','11:15'),c('B','11:25','12:05'),s('Lunch','12:05','12:30','lunch'),c('C','12:30','13:20'),c('D','13:30','14:10')]}},
 mondayAdvisory('2026-11-02',['E','F','G','A','B']),
 adjustedAssembly('2026-11-05','Adjusted assembly schedule',['F','G','A','B','C']),
 mondayAdvisory('2026-11-09',['B','C','D','E','F']),
 {date:'2026-11-12',label:'North Trust Film · sleep-in schedule',kind:'special',variants:{variant1:[s('Attendance in the auditorium · swipe in at kiosk','08:30','08:35'),s('North Trust Film in the auditorium and overflow spaces','08:35','10:35','assembly'),s('Debrief in Advisories','10:40','10:55','advisory'),c('E','11:05','11:55'),...laterMidday('F','G')],variant2:[s('Attendance in the auditorium · swipe in at kiosk','08:30','08:35'),s('North Trust Film in the auditorium and overflow spaces','08:35','10:35','assembly'),s('Debrief in Advisories','10:40','10:55','advisory'),c('E','11:05','11:55'),...earlierMidday('F','G')]}},
 {date:'2026-11-24',label:'Thanksgiving Assembly · early dismissal',kind:'special',variants:{variant1:[advisory(),c('A','08:10','08:45'),c('B','08:55','09:30'),c('C','09:40','10:15'),s('Thanksgiving Assembly','10:25','11:10','assembly'),c('D','11:20','11:55'),s('Lunch','11:55','12:15','lunch'),c('E','12:20','12:55')],variant2:[advisory(),c('A','08:10','08:45'),c('B','08:55','09:30'),c('C','09:40','10:15'),s('Thanksgiving Assembly','10:25','11:10','assembly'),s('Lunch','11:15','11:35','lunch'),c('D','11:35','12:10'),c('E','12:20','12:55')]}},
 closed('2026-11-25','Thanksgiving Break · no school'),closed('2026-11-26','Thanksgiving Break · no school'),closed('2026-11-27','Thanksgiving Break · no school'),
 adjustedFlex('2026-11-30','Adjusted advisory and Flex schedule',['F','G','A','B','C']),adjustedFlex('2026-12-01','Adjusted advisory and Flex schedule',['D','E','F','G','A']),adjustedAssembly('2026-12-03','Adjusted assembly schedule',['G','A','B','C','D']),adjustedAssembly('2026-12-17','Adjusted assembly schedule',['A','B','C','D','E']),
 {date:'2026-12-18',label:'All-School Holiday Assembly · early dismissal',kind:'special',countsForRotation:true,variants:{variant1:[advisory(),s('All-School Holiday Assembly at North Campus','08:15','10:00','assembly'),c('F','10:00','10:25'),c('G','10:35','11:00'),c('A','11:10','11:35'),s('Lunch','11:35','12:00','lunch'),c('B','12:00','12:25'),c('C','12:35','13:00')],variant2:[advisory(),s('All-School Holiday Assembly at North Campus','08:15','10:00','assembly'),c('F','10:00','10:25'),c('G','10:35','11:00'),s('Lunch','11:00','11:25','lunch'),c('A','11:25','11:50'),c('B','12:00','12:25'),c('C','12:35','13:00')]}} ,
 ...['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01'].map(date=>closed(date,'Winter Break · no school')),
 examReview('2027-01-07','Exam Review Day A–G',['A','B','C','D','E','F','G']),examReview('2027-01-08','Exam Review Day G–A',['G','F','E','D','C','B','A']),closed('2027-01-11','Upper School Reading Day · no school'),
 ...midterms.map(({date,summary,midterms})=>({...noRegular(date,`Midterms · ${summary}`),midterms})),closed('2027-01-18','Martin Luther King Jr. Day · no school'),
 {date:'2027-01-19',label:'Exam Return Day A–G',kind:'special',countsForRotation:false,slots:[advisory(),c('A','08:10','08:25'),c('B','08:35','08:50'),c('C','09:00','09:15'),c('D','09:25','09:40'),c('E','09:50','10:05'),c('F','10:15','10:30'),c('G','10:40','10:55'),s('Lunch','11:00','11:50','lunch'),s('One-on-one advisee meetings','12:00','14:00','advisory')]},
 {date:'2027-01-20',label:'Day 1 · planner rotation reset',kind:'special',rotationIndex:0},
 {date:'2027-01-21',label:'Martin Luther King Jr. Assembly · adjusted schedule',kind:'special',variants:{variant1:[advisory(),s('Assembly','08:15','09:30','assembly'),c('F','09:40','10:25'),c('G','10:35','11:20'),c('A','11:30','12:15'),s('Lunch','12:15','12:45','lunch'),c('B','12:55','13:40'),c('C','13:50','14:35')],variant2:[advisory(),s('Assembly','08:15','09:30','assembly'),c('F','09:40','10:25'),c('G','10:35','11:20'),s('Lunch','11:20','11:50','lunch'),c('A','12:00','12:45'),c('B','12:55','13:40'),c('C','13:50','14:35')]}},
 {date:'2027-01-28',label:'Adjusted assembly schedule',kind:'special',variants:{variant1:[advisory(),c('C','08:10','08:55'),c('D','09:05','09:50'),s('Assembly','10:00','11:20','assembly'),c('E','11:30','12:15'),s('Lunch','12:15','12:40','lunch'),c('F','12:50','13:30'),c('G','13:40','14:40')],variant2:[advisory(),c('C','08:10','08:55'),c('D','09:05','09:50'),s('Assembly','10:00','11:20','assembly'),s('Lunch','11:20','11:45','lunch'),c('E','11:55','12:40'),c('F','12:50','13:30'),c('G','13:40','14:40')]}},
 adjustedAssembly('2027-02-04','Shakespeare Competition · adjusted schedule',['G','A','B','C','D']),closed('2027-02-11','Faculty Development / Long Winter Weekend · no school'),closed('2027-02-12','Long Winter Weekend · no school'),closed('2027-02-15','Long Winter Weekend · no school'),adjustedAssembly('2027-02-25','Adjusted assembly schedule',['D','E','F','G','A'],{assemblyStart:'10:10'}),
 ...['2027-03-08','2027-03-09','2027-03-10','2027-03-11','2027-03-12','2027-03-15','2027-03-16','2027-03-17','2027-03-18','2027-03-19'].map(date=>closed(date,'Winter Break · no school')),closed('2027-03-26','Good Friday · no school'),
 adjustedAssembly('2027-04-08','Adjusted assembly schedule',['A','B','C','D','E'],{assemblyStart:'10:10'}),adjustedAssembly('2027-04-15','Adjusted assembly schedule',['E','F','G','A','B']),adjustedAssembly('2027-04-29','End of 4th Interim · adjusted schedule',['F','G','A','B','C'],{assemblyStart:'10:10'}),noRegular('2027-04-30','Community Service Day · no regular classes'),
 {date:'2027-05-17',label:'Adjusted schedule',kind:'special',variants:{variant1:[s('Morning Meeting','07:45','08:00','assembly'),c('E','08:10','09:10'),c('F','09:20','10:20'),c('G','10:30','11:30'),c('A','11:40','12:40'),s('Lunch','12:40','13:10','lunch'),c('B','13:15','14:15')],variant2:[s('Morning Meeting','07:45','08:00','assembly'),c('E','08:10','09:10'),c('F','09:20','10:20'),c('G','10:30','11:30'),s('Lunch','11:30','11:55','lunch'),c('A','12:05','13:05'),c('B','13:15','14:15')]}},
 {date:'2027-05-19',label:'Graduation · adjusted schedule',kind:'special',variants:{variant1:[advisory('08:45','09:00'),c('A','09:10','09:40'),c('B','09:50','10:20'),c('C','10:30','11:00'),c('D','11:10','11:40'),c('E','11:50','12:20'),s('Lunch','12:30','13:05','lunch')],variant2:[advisory('08:45','09:00'),c('A','09:10','09:40'),c('B','09:50','10:20'),c('C','10:30','11:00'),c('D','11:10','11:40'),s('Lunch','11:50','12:25','lunch'),c('E','12:35','13:05')]}},
 {date:'2027-05-20',label:'South Graduation · adjusted schedule',kind:'special',variants:{variant1:[advisory(),c('F','08:10','09:10'),c('G','09:20','10:20'),c('A','10:30','11:30'),c('B','11:40','12:40'),s('Lunch','12:40','13:10','lunch'),c('C','13:15','14:15')],variant2:[advisory(),c('F','08:10','09:10'),c('G','09:20','10:20'),c('A','10:30','11:30'),s('Lunch','11:30','11:55','lunch'),c('B','12:05','13:05'),c('C','13:15','14:15')]}},
 examReview('2027-05-27','Exam Review Day A–G',['A','B','C','D','E','F','G']),examReview('2027-05-28','Exam Review Day G–A',['G','F','E','D','C','B','A']),closed('2027-05-31','Memorial Day · no school'),
 ...['2027-06-01','2027-06-02','2027-06-03','2027-06-04'].map(date=>noRegular(date,'Upper School final exams · no regular classes')),closed('2027-06-07','Exam Grading Day · no classes'),
 {date:'2027-06-08',label:'Exam Return Day · last day',kind:'special',countsForRotation:false,slots:[advisory(),c('A','08:10','08:20'),c('B','08:30','08:40'),c('C','08:50','09:00'),c('D','09:10','09:20'),c('E','09:30','09:40'),c('F','09:50','10:00'),c('G','10:10','10:20'),s('Upper School Closing Ceremonies','11:00','12:00','assembly')]}
];

export const plannerAnnouncements=[
 ['planner-2026-09-07-senior-bbq','Senior BBQ','5:00–6:00 pm at WCK.','2026-09-07','2026-09-07'],
 ['planner-2026-09-15-picture-day','School Picture Day','Grade 12: 11:05–11:40; Grade 11: 12:30–1:00; Grade 10: 1:05–1:50; Grade 9: 1:30–2:30.','2026-09-15','2026-09-15'],
 ['planner-2026-09-17-north-dinner','North Annual Dinner','6:30 pm at North Campus. Juniors serve.','2026-09-17','2026-09-17'],
 ['planner-2026-09-24-south-dinner','South Annual Dinner','7:00 pm. Grade 9 students serve.','2026-09-24','2026-09-24'],
 ['planner-2026-10-09','End of 1st Interim','Academic checkpoint from the 2026–27 planner.','2026-10-09','2026-10-09'],
 ['planner-2026-10-15-curriculum-night','Joint Upper School Curriculum Night','6:30 pm via Zoom.','2026-10-15','2026-10-15'],
 ['planner-2026-10-16-homecoming','Homecoming Weekend','Homecoming activities run Friday and Saturday. The Homecoming Dance is Saturday, 7:00–10:00 pm.','2026-10-16','2026-10-17'],
 ['planner-2026-10-20-retakes','School Picture Retake Day','Picture retakes are scheduled today.','2026-10-20','2026-10-20'],
 ['planner-2026-10-26-prevention','Pathways to Prevention Week','Grade 10 program during English classes.','2026-10-26','2026-10-30'],
 ['planner-2026-10-30','End of 1st Quarter','Academic checkpoint from the 2026–27 planner.','2026-10-30','2026-10-30'],
 ['planner-2026-10-30-arts','Upper School Arts Assembly','North and South Arts Assembly, 8:10–9:30 am. The school day follows a special bell schedule.','2026-10-30','2026-10-30'],
 ['planner-2026-11-03-pact','PACT for Grades 10 and 11','PACT testing is scheduled today for Grades 10 and 11.','2026-11-03','2026-11-03'],
 ['planner-2026-11-12-fall-play','Upper School Fall Play','Performances Thursday and Friday at 6:30 pm.','2026-11-12','2026-11-13'],
 ['planner-2026-11-16-winter-sports','Upper School Winter Sports','The winter sports season begins today.','2026-11-16','2026-11-16'],
 ['planner-2026-11-19-south-musical','South Musical','Performances Thursday through Saturday at 7:00 pm.','2026-11-19','2026-11-21'],
 ['planner-2026-11-23-turkey-bowl','Turkey Bowl and Varsity Team Dinner','Turkey Bowl at 2:45 pm; Varsity Team Dinner at 6:30 pm.','2026-11-23','2026-11-23'],
 ['planner-2026-12-04','End of 2nd Interim','Academic checkpoint from the 2026–27 planner.','2026-12-04','2026-12-04'],
 ['planner-2026-12-11-winterfest','South Winterfest','South Winterfest runs Friday and Saturday.','2026-12-11','2026-12-12'],
 ['planner-2026-12-14-latin-carol','Latin Carol Concert','6:30 pm at the Lake Avenue Campus.','2026-12-14','2026-12-14'],
 ['planner-2026-12-18-holiday-assembly','North All-School Holiday Assembly','8:15 am at North Campus; early dismissal follows the special schedule.','2026-12-18','2026-12-18'],
 ['planner-2027-01-08','End of 2nd Quarter','Exam Review Day G–A.','2027-01-08','2027-01-08'],
 ['planner-2027-01-exams','Upper School Exams',midterms.map(({date,summary})=>`Jan ${date.slice(-2)}: ${summary}.`).join(' '),'2027-01-12','2027-01-15'],
 ['planner-2027-01-19-college-night','North College Night','6:30 pm in the auditorium Theater. Attendance is mandatory for all juniors.','2027-01-19','2027-01-19'],
 ['planner-2027-01-21-mlk-assembly','Martin Luther King Jr. Assembly','The school day follows the special assembly schedule.','2027-01-21','2027-01-21'],
 ['planner-2027-01-28-service-study','Community Service / Off-Campus Study Night','6:00–7:00 pm.','2027-01-28','2027-01-28'],
 ['planner-2027-01-30-brown-white','Brown & White Dance','8:00–11:00 pm.','2027-01-30','2027-01-30'],
 ['planner-2027-02-04-shakespeare','Shakespeare Competition','10:00 am at South. The school day follows an adjusted schedule.','2027-02-04','2027-02-04'],
 ['planner-2027-02-19','End of 3rd Interim','Academic checkpoint from the 2026–27 planner.','2027-02-19','2027-02-19'],
 ['planner-2027-02-25-winter-musical','Upper School Winter Musical','Performances Thursday and Friday at 6:30 pm; Saturday at 2:00 and 6:30 pm.','2027-02-25','2027-02-27'],
 ['planner-2027-02-27-spring-sports','Upper School Spring Sports','The spring sports season begins today.','2027-02-27','2027-02-27'],
 ['planner-2027-03-02-testing','Grade 11 SAT / testing day','SATs for Grade 11 at North and South. North Grade 9 students take the Pre-ACT.','2027-03-02','2027-03-02'],
 ['planner-2027-03-04-father-son','Father-Son Dinner','6:30 pm at North Campus.','2027-03-04','2027-03-04'],
 ['planner-2027-03-05-spring-break','Spring Break begins','Regular dismissal today; classes resume Monday, March 22.','2027-03-05','2027-03-05'],
 ['planner-2027-03-23-team-dinner','Winter Varsity Team Dinner','Winter Varsity Team Dinner is scheduled today.','2027-03-23','2027-03-23'],
 ['planner-2027-03-25-orientation','Grade 8 Orientation to Upper School','Grade 8 orientation is scheduled today.','2027-03-25','2027-03-25'],
 ['planner-2027-04-02','End of 3rd Quarter','Academic checkpoint from the 2026–27 planner.','2027-04-02','2027-04-02'],
 ['planner-2027-04-06-student-programs','Senior Career Day and student testing','Senior Career Day; North Grade 9 Pre-ACT; South Grade 11 ACTs.','2027-04-06','2027-04-06'],
 ['planner-2027-04-16-south-dance','South Spring Dance & Concert','7:00 pm.','2027-04-16','2027-04-16'],
 ['planner-2027-04-29','End of 4th Interim','Adjusted schedule today.','2027-04-29','2027-04-29'],
 ['planner-2027-04-29-performing-arts','Upper School Performing Arts Showcase and South Choral Concert','Upper School Performing Arts Showcase at 6:30 pm; South Choral Concert at 7:00 pm.','2027-04-29','2027-04-29'],
 ['planner-2027-04-30-service-day','Community Service Day','No regular classes. Follow the program instructions from school.','2027-04-30','2027-04-30'],
 ['planner-2027-ap-exams','AP Exam Weeks','May 3: Human Geography / Physics C: Mechanics (AM); Biology / Italian Language & Culture (PM). May 4: Business & Personal Finance / US Government & Politics (AM); European History / Microeconomics (PM). May 5: Cybersecurity / English Literature & Composition (AM); Physics 1 / Physics C: Electricity and Magnetism (PM). May 6: French Language & Culture / World History: Modern (AM); African American Studies / Chemistry (PM). May 7: US History / Macroeconomics (AM). May 10: Calculus AB / Calculus BC (AM). May 11: Statistics (PM). May 12: English Language & Composition (AM); Art History / Computer Science A (PM). May 13: Spanish Language & Culture (AM); Chinese Language & Culture / Environmental Science (PM). May 14: Comparative Government & Politics / Computer Science Principles / Spanish Literature & Culture (AM); Latin / Psychology (PM). Confirm rooms and any updates with school.','2027-05-03','2027-05-14'],
 ['planner-2027-05-11-senior-grades','Senior Grades Due','Senior grades are due today.','2027-05-11','2027-05-11'],
 ['planner-2027-05-14','Senior Exams','Senior exams begin on this Day 5 schedule.','2027-05-14','2027-05-14'],
 ['planner-2027-05-17-senior-events','Senior Awards and Senior Faculty Dinner','Senior Awards at 3:00 pm; Senior Faculty Dinner at 5:00 pm.','2027-05-17','2027-05-17'],
 ['planner-2027-05-18-senior-prom','Senior Prom','4:00 pm, as printed in the planner.','2027-05-18','2027-05-18'],
 ['planner-2027-05-19','Upper School Graduation','Graduation is listed for 3:00 pm; the school day uses an adjusted schedule.','2027-05-19','2027-05-19'],
 ['planner-2027-05-20-south-graduation','South Graduation','3:00 pm; the school day uses an adjusted schedule.','2027-05-20','2027-05-20'],
 ['planner-2027-05-28','End of 4th Quarter','Exam Review Day G–A.','2027-05-28','2027-05-28'],
 ['planner-2027-finals','Upper School Final Exams','June 1: Math at 9:00 am, English at 1:00 pm. June 2: Science at 9:00 am, conflicts at 1:00 pm. June 3: Modern Language & Classics at 9:00 am, Computer Science at 1:00 pm. June 4: History at 9:00 am, conflicts from 1:00–3:00 pm.','2027-06-01','2027-06-04'],
 ['planner-2027-06-07-sports-dinner','Spring Varsity Sports Dinner','The Spring Varsity Sports Dinner is scheduled today.','2027-06-07','2027-06-07'],
 ['planner-2027-06-08','Last day of school','Exam Return Day A–G and Upper School Closing Ceremonies, 11:00 am–12:00 pm.','2027-06-08','2027-06-08']
 ,['planner-2027-06-08-junior-prom','Junior Prom','8:00 pm.','2027-06-08','2027-06-08']
].map(([id,title,body,start_date,end_date])=>({id,title,body,start_date,end_date,severity:'info'}));
