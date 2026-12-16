const HEADER_LINE=/^(?:u\.?s\.?\s+)?(?:upper\s+school\s+)?(?:lunch|dining)(?:\s+menu)?$/i;
const CLOSURE_LINE=/^(?:school\s+closed|campus\s+closed|no\s+school|no\s+lunch|no\s+dining(?:\s+service)?|dining\s+hall\s+closed|winter\s+break|spring\s+break|thanksgiving\s+(?:break|recess|vacation)|holiday\s+break|closed(?:\s+for\s+.+)?)$/i;
const OCCASION_LINE=/^(?:happy\s+holidays?|happy\s+thanksgiving|welcome\s+back|senior\s+lunch|faculty\s+lunch|special\s+menu|holiday\s+(?:feast|lunch|menu)|chef'?s\s+special|spirit\s+day(?:\s+lunch)?)$/i;
const STATION_PREFIX=/^(hot\s+bar|protein\s+bowls?|action\s+station|carving\s+station|pasta\s+bar|taco\s+bar|noodle\s+bar|deli(?:\s+bar)?|grill(?:\s+station)?|panini\s+bar|comfort\s+bar|chef'?s\s+table)\s*:\s*(.+)$/i;
const DAILY_BAR_PREFIX=/^(build\s+your\s+own\s+salad|salad\s+bar|deli\s+bar|sandwich\s+bar|yogurt\s+bar)\s*(?::\s*(.+))?$/i;
const DAILY_STAPLE=/^(?:seasonal\s+fruit(?:,\s*yogurt(?:,\s*granola)?)?|fresh\s+fruit|fruit\s+bar|yogurt\s*(?:&|and|,)\s*granola|pasta\s+with\s+marinara(?:\s+sauce)?|plain\s+pasta(?:\s+with\s+marinara)?|gluten[- ]free\s+options?)$/i;
const SOUP_LINE=/\b(?:soup|chowder|bisque|chili|broth|stew|minestrone|gazpacho|ramen\s+broth)\b/i;
const DESSERT_LINE=/\b(?:pie|cake|cannoli|brownie|brownies|cookie|cookies|cobbler|tart|mousse|pudding|gelato|ice\s+cream|sorbet|cupcake|churro|churros|bar\s+dessert|tiramisu|crisp|cheesecake|macaron|pastry|pastries|donut|doughnut)\b/i;
const MAIN_KEYWORD=/\b(?:chicken|turkey|beef|sirloin|steak|pork|salmon|fish|cod|tilapia|shrimp|tuna|tofu|meatloaf|meatball|meatballs|sausage|burger|burgers|panini|paninis|sandwich|sandwiches|wrap|wraps|quesadilla|quesadillas|taco|tacos|burrito|fajita|enchilada|pizza|lasagna|bolognese|alfredo|ravioli|mac(?:aroni)?\s*(?:&|and)\s*cheese|curry|teriyaki|katsu|gyros?|falafel|shawarma|brisket|ribs|wings?|patties|patty|francese|(?:chicken|eggplant|veal)\s+parmesan|piccata|marsala|stroganoff|pad\s+thai|stir\s*fry|bowl|bowls|sliders?|sub|subs|hoagie|cheesesteak|cheese\s+steak|calzone|stromboli|empanada|empanadas|pot\s+pie|pulled\s+pork|roast\s+beef|hot\s+dog|corn\s+dog|ham\s+and\s+cheese|grilled\s+cheese|baked\s+ziti)\b/i;
const SIDE_KEYWORD=/\b(?:rice|quinoa|pilaf|cous\s*cous|polenta|potato|potatoes|fries|chips|yucca|yuca|biscuit|biscuits|bread|naan|roll|rolls|pita|corn|broccoli|broccolini|cauliflower|spinach|asparagus|squash|green\s+beans|beans|peppers|onions|eggplant|brussels|carrots|vegetables?|veggies|salad|endive|watercress|cheese\s+board|coleslaw|slaw|plantains|edamame|hummus|applesauce|apple\s+slices)\b/i;
const LEADING_EMOJI=/^((?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)+)\s+/u;

function titleCaseStation(label){
 return String(label||'').trim().toLowerCase().replace(/(^|[\s/-])\p{L}/gu,match=>match.toUpperCase());
}

export function normalizeNorthLine(raw){
 let text=String(raw||'').normalize('NFKC')
  .replace(/\s+/g,' ')
  .replace(/\bw([A-Z][a-z])/g,'w/ $1')
  .replace(/\s+([,.;:!?])/g,'$1')
  .replace(/([,;:])(?=\S)/g,'$1 ')
  .replace(/\bcorn on the cobb\b/gi,'Corn on the Cob')
  .trim();
 const letters=text.replace(/[^\p{L}]/gu,'');
 if(letters&&letters===letters.toUpperCase()&&letters.length>3){
  text=text.toLowerCase().replace(/(^|[\s/(-])\p{L}/gu,match=>match.toUpperCase());
 }
 return text.replace(/\bBbq\b/g,'BBQ').replace(/\bBlt\b/g,'BLT').replace(/\bPb&j\b/gi,'PB&J');
}

export function splitLeadingEmoji(value){
 const raw=String(value||'').trim();
 const match=raw.match(LEADING_EMOJI);
 if(!match)return {emoji:'',text:raw};
 return {emoji:match[1],text:raw.slice(match[0].length).trim()};
}

export function isClosedMenuItem(value){
 const {text}=splitLeadingEmoji(value);
 const normalized=normalizeNorthLine(text);
 return !!normalized&&CLOSURE_LINE.test(normalized);
}

export function isClosedMenu(items){
 const list=(Array.isArray(items)?items:[]).map(item=>String(item||'').trim()).filter(Boolean);
 return list.length>0&&list.every(isClosedMenuItem);
}

export function parseNorthMenuLines(description='',title=''){
 if(isClosedMenuItem(title))return {closed:true,reason:normalizeNorthLine(title),items:[]};
 const sourceLines=String(description||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const fallbackLines=sourceLines.length?sourceLines:String(title||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const filtered=fallbackLines.filter(line=>!HEADER_LINE.test(line));
 if(!filtered.length)return {closed:false,reason:'',items:[]};
 if(filtered.every(isClosedMenuItem)){
  return {closed:true,reason:normalizeNorthLine(filtered[0]),items:[]};
 }
 const items=[];
 const seen=new Set();
 const push=entry=>{
  const cleaned=normalizeNorthLine(entry);
  if(!cleaned||HEADER_LINE.test(cleaned)||isClosedMenuItem(cleaned))return;
  const key=cleaned.toLowerCase();
  if(seen.has(key))return;
  seen.add(key);
  items.push(cleaned);
 };
 for(const line of filtered){
  const stationMatch=line.match(STATION_PREFIX);
  if(stationMatch){
   const station=titleCaseStation(stationMatch[1]);
   const body=stationMatch[2].trim();
   const parts=body.includes(';')?body.split(';').map(part=>part.trim()).filter(Boolean):[body];
   for(const part of parts)push(`${station}: ${part}`);
   continue;
  }
  push(line);
 }
 return {closed:false,reason:'',items};
}

function classifyNorthEntry(raw){
 const {emoji,text:unstripped}=splitLeadingEmoji(raw);
 const text=normalizeNorthLine(unstripped);
 if(!text||HEADER_LINE.test(text))return null;
 if(CLOSURE_LINE.test(text))return {kind:'closed',emoji,title:text,detail:'',station:'',tag:''};
 if(OCCASION_LINE.test(text))return {kind:'note',emoji,title:text,detail:'',station:'',tag:''};

 const dailyBar=text.match(DAILY_BAR_PREFIX);
 if(dailyBar){
  return {kind:'daily',emoji,title:titleCaseStation(dailyBar[1]),detail:dailyBar[2]?normalizeNorthLine(dailyBar[2]):'',station:'Daily Bar',tag:'Daily'};
 }
 if(DAILY_STAPLE.test(text)){
  return {kind:'daily',emoji,title:text,detail:'',station:'',tag:'Daily'};
 }

 const stationMatch=text.match(STATION_PREFIX);
 if(stationMatch){
  const station=titleCaseStation(stationMatch[1]);
  const content=normalizeNorthLine(stationMatch[2]);
  if(DAILY_STAPLE.test(content)&&!/bar/i.test(content)){
   return {kind:'main',emoji,title:content,detail:'',station,tag:station};
  }
  const colonSplit=content.match(/^([^,]+),\s*(.+)$/);
  if(/protein\s+bowls?/i.test(station)&&colonSplit){
   return {kind:'main',emoji,title:colonSplit[1].trim(),detail:colonSplit[2].trim(),station,tag:station};
  }
  return {kind:'main',emoji,title:content,detail:'',station,tag:station};
 }

 if(SOUP_LINE.test(text)){
  return {kind:'side',emoji,title:text,detail:'',station:'',tag:'Soup',isGenericSoup:/^soup of the day$/i.test(text)};
 }
 if(DESSERT_LINE.test(text)){
  return {kind:'dessert',emoji,title:text,detail:'',station:'',tag:'Dessert'};
 }
 if(MAIN_KEYWORD.test(text)&&!(/^(?:cheese\s+board|garlic\s+bread|naan\s+bread|buttermilk\s+biscuits)$/i.test(text))){
  return {kind:'main',emoji,title:text,detail:'',station:'',tag:''};
 }
 if(SIDE_KEYWORD.test(text)){
  return {kind:'side',emoji,title:text,detail:'',station:'',tag:''};
 }
 return {kind:'other',emoji,title:text,detail:'',station:'',tag:''};
}

export function structureNorthMenu(items){
 const list=Array.isArray(items)?items:[];
 if(isClosedMenu(list)){
  const first=normalizeNorthLine(splitLeadingEmoji(list[0]).text);
  return {closed:true,closedReason:first||'School closed',notes:[],featured:null,mains:[],sides:[],desserts:[],daily:[],totalCount:0};
 }
 const notes=[],mains=[],sides=[],desserts=[],daily=[],others=[];
 for(const raw of list){
  const entry=classifyNorthEntry(raw);
  if(!entry||entry.kind==='closed')continue;
  if(entry.kind==='note')notes.push(entry);
  else if(entry.kind==='main')mains.push(entry);
  else if(entry.kind==='side')sides.push(entry);
  else if(entry.kind==='dessert')desserts.push(entry);
  else if(entry.kind==='daily')daily.push(entry);
  else others.push(entry);
 }

 if(!mains.length&&others.length){
  mains.push(others.shift());
 }
 sides.push(...others);

 let featured=null;
 if(mains.length){
  featured=mains.shift();
 }else{
  const nonGenericSideIndex=sides.findIndex(item=>!item.isGenericSoup);
  if(nonGenericSideIndex>=0)featured=sides.splice(nonGenericSideIndex,1)[0];
  else if(sides.length)featured=sides.shift();
  else if(desserts.length)featured=desserts.shift();
  else if(daily.length)featured=daily.shift();
 }

 const totalCount=(featured?1:0)+mains.length+sides.length+desserts.length+daily.length;
 return {closed:false,closedReason:'',notes,featured,mains,sides,desserts,daily,totalCount};
}

export function northHighlightItems(items){
 const structured=structureNorthMenu(items);
 if(structured.closed)return [];
 const format=entry=>{
  const prefix=entry.emoji?`${entry.emoji} `:'';
  const label=entry.station&&/protein\s+bowls?/i.test(entry.station)?`${entry.station}: ${entry.title}`:entry.title;
  return `${prefix}${label}`.trim();
 };
 const ordered=[
  ...(structured.featured?[structured.featured]:[]),
  ...structured.mains,
  ...structured.sides.filter(item=>!item.isGenericSoup),
  ...structured.desserts,
  ...structured.sides.filter(item=>item.isGenericSoup),
  ...structured.daily
 ];
 return ordered.map(format).filter(Boolean);
}

export function adjacentMenuDate(menus,selectedDate,{school=''}={}){
 const dates=[...new Set(
  (Array.isArray(menus)?menus:[])
   .filter(menu=>menu?.date&&(!school||menu.school===school)&&Array.isArray(menu.items)&&menu.items.length&&!isClosedMenu(menu.items))
   .map(menu=>menu.date)
 )].sort();
 const next=dates.find(date=>date>selectedDate)||null;
 const prev=[...dates].reverse().find(date=>date<selectedDate)||null;
 return {next,prev,nearest:next||prev||null};
}
