"use strict";

const byId=id=>document.getElementById(id);
const fullNumber=new Intl.NumberFormat("ru-RU",{maximumFractionDigits:1});
const compactNumber=new Intl.NumberFormat("ru-RU",{notation:"compact",maximumFractionDigits:1});
const fmt=value=>value>=1e15?value.toExponential(2):value>=100000?compactNumber.format(value):fullNumber.format(value);
const count=value=>fmt(Math.floor(value));
const now=Date.now();
const loaded=readGame(now);
let state=loaded.state;
let tab="mine";
let selectedSlot=0, selectedQuestMine=null, oreScope="local";
let pendingConfirm=null;
let hiddenBefore=document.hidden;
let renderedMine=-1;
let nextHistory=now+10000;

function announce(message,rarity=0) {
  const box=byId("notices");
  const toast=document.createElement("div");
  toast.className="notice rarity-"+rarity;
  toast.textContent=message;
  const limit=matchMedia("(max-width: 540px)").matches?2:4;
  while(box.children.length>=limit) box.firstElementChild.remove();
  box.append(toast);
  setTimeout(()=>toast.remove(),3800);
}

function save() {
  const indicator=byId("save-state");
  try {
    localStorage.setItem(SAVE_KEY,JSON.stringify(state));
    indicator.classList.remove("warning");
    put(indicator.lastElementChild,"Автосохранение");
  } catch {
    indicator.classList.add("warning");
    put(indicator.lastElementChild,"Сохранение недоступно");
  }
}

function put(element,value) {
  if(element.textContent!==value) element.textContent=value;
}
function fragment(id,html) {
  const element=byId(id);
  if(element.dataset.rendered===html) return;
  const focused=document.activeElement;
  const isFocused=element.contains(focused);
  const focusState=isFocused ? [focused.id,focused.dataset.action,focused.dataset.key] : null;
  const scroll=element.scrollTop;
  element.innerHTML=html;
  element.dataset.rendered=html;
  element.scrollTop=scroll;
  if(focusState) [...element.querySelectorAll("button,select")].find(control=>(focusState[0]&&control.id===focusState[0])||
    (focusState[1]&&control.dataset.action===focusState[1]&&control.dataset.key===focusState[2]))?.focus({preventScroll:true});
}
function button(label,action,key="",disabled=false,extra="") {
  return '<button type="button" class="secondary '+extra+'" data-action="'+action+'" data-key="'+key+'"'+(disabled?" disabled":"")+'>'+label+'</button>';
}
function actionRow(...buttons) {return '<div class="actions">'+buttons.join("")+'</div>';}
function title(text,description="") {return '<h3>'+text+'</h3>'+(description?'<p class="subtle">'+description+'</p>':"");}
function card(head,content,style="") {return '<article class="card '+style+'"><h4>'+head+'</h4>'+content+'</article>';}
function box(head,content,description="") {return '<section class="inner-panel">'+title(head,description)+content+'</section>';}
function grid(content,kind="") {return '<div class="card-grid '+kind+'">'+content+'</div>';}
function p(text) {return '<p>'+text+'</p>';}
function progress(value,max,label) {
  return '<progress class="small-progress" aria-label="'+label+'" max="'+Math.max(1,max)+'" value="'+Math.min(value,max)+'"></progress>';
}
function duration(end) {
  return count(Math.max(0,Math.ceil((end-Date.now())/1000)))+" с";
}
function info(label,value) {return card(label,"<strong>"+value+"</strong>");}

function renderHeader() {
  const b=bonuses(), mine=mineNow();
  put(byId("sector-code"),"ЭКСПЕДИЦИЯ "+String(state.resets+1).padStart(2,"0")+" / СЕКТОР "+String(state.active+1).padStart(2,"0"));
  put(byId("world-context"),mine.name+" · "+mine.lore);
  put(byId("balance"),count(state.balance));
  put(byId("power"),fmt(output(state,"manual",b)*(activeEvent("surge")?1.5:1)));
  put(byId("rate"),fmt(output(state,"auto",b)*(activeEvent("surge")?1.5:1)));
  put(byId("level"),count(levelOf(state)));
  for(const key of ["coins","alloy","insight","cores"]) put(byId(key),fmt(state[key]));
}

function renderMine() {
  const mine=mineNow(), region=regionNow(), level=levelOf(state);
  if(renderedMine!==state.active) {
    document.documentElement.style.setProperty("--accent",mine.color);
    byId("mineral").style.filter="hue-rotate("+[0,55,218,101,214,32,-55,223,88,132,74,164][state.active]+"deg)";
    renderedMine=state.active;
  }
  put(byId("sector"),mine.name);
  put(byId("scan-label"),"ГЕОЛОГИЧЕСКИЙ СКАН / "+String(state.active+1).padStart(2,"0"));
  put(byId("depth-label"),"Глубина "+count(region.depth)+" / "+count(mine.depth)+" м");
  put(byId("mine-feature"),mine.feature);
  const shaft=byId("shaft-progress");
  shaft.max=mine.depth;
  shaft.value=region.depth;
  const event=byId("event-banner");
  event.hidden=state.event?.mine!==state.active;
  if(!event.hidden) put(event,eventLabels[state.event.type]+" · "+duration(state.event.end));
  fragment("shop-list",upgrades.map(item=>{
    const owned=state.owned[item.id]||0, cost=price(item);
    const label=owned>=UPGRADE_LIMIT?"Максимум":level<item.level?"Ур. "+item.level:"◆ "+count(cost);
    return '<article class="item"><span aria-hidden="true" class="item-icon '+(item.kind==="auto"?"amber":"mint")+'">'+item.icon+'</span>'+
      '<div><h3>'+item.name+' <span>×'+owned+'</span></h3><p>+'+item.output+(item.kind==="auto"?" / сек":" / удар")+'</p></div>'+
      button(label,"machine",item.id,owned>=UPGRADE_LIMIT||level<item.level||state.balance<cost)+'</article>';
  }).join(""));
  put(byId("map-count"),"Открыто "+(state.unlocked+1)+" из "+mines.length);
  fragment("map-list",mines.map(m=>'<button type="button" data-action="travel" data-key="'+m.index+'"'+
    (m.index===state.active?' aria-current="location"':"")+
    (m.index>state.unlocked||state.trial?" disabled":"")+'>'+String(m.index+1).padStart(2,"0")+' · '+m.name+'</button>').join(""));
  const boss=byId("boss-panel");
  boss.hidden=!mine.boss || region.depth<mine.depth;
  if(!boss.hidden) {
    const hp=region.bossHp??mine.boss.hp;
    fragment("boss-panel","<strong>"+mine.boss.name+(hp===0?" · повержен":"")+"</strong>"+
      (hp>0?progress(hp,mine.boss.hp,"Здоровье стража")+p("Ручные удары наносят урон стражу · "+count(Math.ceil(hp))+" ОЗ"):p("Награда: реликвия, очки исследований и ядро")));
  }
  const trial=byId("trial-panel");
  trial.hidden=state.active!==11||!region.wins;
  if(!trial.hidden) {
    const current=state.trial, index=current?.index??(state.records.trials||0)%trialGoals.length;
    const goal=trialGoals[index], target=trialTarget(index), names=["Пройти глубину вручную","Собрать пробы вручную","Найти редкие пробы вручную"];
    fragment("trial-panel",title("Испытание разлома",names[index]+" · цель "+target)+
      (current?progress(current.progress,target,"Прогресс испытания")+p(count(current.progress)+" / "+target+" · "+duration(current.end)):
        actionRow(button("Начать · "+goal.time+" с","trial"))));
  }
}

function gearInfo(item) {
  const rank=Math.max(1,state.gear[item.id]||1);
  const label=item.effect[1];
  return rarities[item.rarity]+" · "+label+" +"+fmt(effects[item.effect[0]]*item.strength*(1+.2*(rank-1))*100)+"%"+
    (item.trait?" · "+effectLabels[item.trait[0]]+" +"+fmt(item.trait[1]*100)+"%":"");
}
function renderInventory() {
  const slotCards=slots.map((slot,i)=>card(slot,p(gearById[state.equipped[i]]?.name||"Свободно"))).join("");
  const sets=equipmentSets.map((name,i)=>{
    const n=Object.values(state.equipped).filter(id=>gearById[id].set===i).length;
    return n?card(name,p(n+" / 5 · "+setTraits[i].map((trait,tier)=>[2,3,5][tier]+" предметов: +"+[8,12,20][tier]+"% · "+effectLabels[trait]).join("; "))):"";
  }).join("");
  const pick=slots.map((slot,i)=>button(slot,"filter-slot",i,false,i===selectedSlot?"selected":"")).join("");
  const owned=gear.filter(item=>item.slot===selectedSlot && state.gear[item.id]).map(item=>
    card(item.name,p(gearInfo(item))+p("Ранг "+state.gear[item.id])+actionRow(button(state.equipped[item.slot]===item.id?"Снять":"Экипировать","equip",item.id)),
      "rarity-"+item.rarity+(state.equipped[item.slot]===item.id?" active":""))).join("");
  const collection=ores.filter(ore=>state.collection[ore.id]).map(ore=>card(ore.name,p(rarities[ore.rarity]+" · "+count(state.collection[ore.id])+" найдено"),"rarity-"+ore.rarity)).join("");
  const artifacts=gear.filter(item=>item.slot===4&&state.gear[item.id]).map(item=>card(item.name,p(gearInfo(item)),"rarity-"+item.rarity)).join("");
  fragment("inventory-content",'<div class="slot-grid">'+slotCards+'</div>'+(sets?box("Активные комплекты",grid(sets)):"")+
    box("Экипировка",'<div class="filter-row">'+pick+'</div>'+(owned?grid(owned):p("Здесь появятся предметы из крафта и награды стражей.")),
      "Комплект: 2 предмета дают +12% проходки, 3 дают +22% удачи, 5 дают +30% ручной и автоматической добычи и +25% проходки дронами.")+
    box("Атлас минералов · "+Object.keys(state.collection).length+" / "+ores.length,collection?grid(collection):p("Добудьте первую пробу."))+
    box("Коллекция артефактов",artifacts?grid(artifacts):p("Крафт и стражи открывают реликвии.")));
}

function recipeText(recipe) {
  return count(recipe.coins)+" монет · "+recipe.alloy+" слитк. · "+recipe.qty+" × "+oreById[recipe.ore].name;
}
function renderCraft() {
  const b=bonuses(), stamp=Date.now();
  const scope=oreScope==="local"?ores.filter(o=>o.mine===state.active):ores.filter(o=>state.bag[o.id]>0);
  const market=scope.map(ore=>{
    const amount=state.bag[ore.id]||0;
    return card(ore.name,p(rarities[ore.rarity]+" · "+count(amount)+" шт. · "+fmt(quote(ore,stamp,b))+" монет / шт.")+
      actionRow(button("Продать 1","sell",ore.id,amount<1),button("Продать всё","sell-all",ore.id,amount<1),
        button("Плавить 5","refine",ore.id,amount<5),button("Плавить всё","refine-all",ore.id,amount<5)),"rarity-"+ore.rarity);
  }).join("");
  const recipes=gear.filter(item=>item.slot===selectedSlot).map(item=>{
    const rank=state.gear[item.id]||0, locked=item.mine>state.unlocked, relic=item.set===null;
    const operation=rank?"upgrade":"craft", recipe=gearRecipe(item,operation);
    const fusion=gearRecipe(item,"combine"), prior="gear"+(item.set-1)+"-"+item.slot;
    return card(item.name,p(gearInfo(item))+
      p(locked?"Шахта: "+mines[item.mine].name:rank?"Ранг "+rank:item.set===null?"Награда стража":"Комплект «"+equipmentSets[item.set]+"»")+
      ((!relic||rank)&&rank<10?p(recipeText(recipe))+
        actionRow(button(rank?"Улучшить до "+(rank+1):"Создать",operation,item.id,locked||!affordable(recipe))):"")+
      (!rank&&!relic&&item.set>0?p("Синтез: предмет предыдущего комплекта ранга 2 + "+recipeText(fusion))+
        actionRow(button("Комбинировать","combine",item.id,locked||!affordable(fusion)||!(state.gear[prior]>=2))):""),
      "rarity-"+item.rarity);
  }).join("");
  const filter=slots.map((slot,i)=>button(slot,"filter-slot",i,false,i===selectedSlot?"selected":"")).join("");
  const marketFilter=actionRow(button("Местные пробы","ore-scope","local",false,oreScope==="local"?"selected":""),
    button("Весь запас","ore-scope","all",false,oreScope==="all"?"selected":""));
  fragment("craft-content",
    box("Биржа и плавильня",marketFilter+(market?grid(market,"ore-grid"):p("В запасе пока нет проб.")),
      "Котировки меняются каждые 90 секунд. Обновление через "+Math.ceil((90000-stamp%90000)/1000)+" с. Пять проб дают партию слитков.")+
    box("Автоматизация производства",p(autoFactoryAvailable()?"Автопечь переплавляет обычную руду текущей шахты, пока работают дроны.":"Изучите «Промышленную линию» в ветке инженера.")+
      actionRow(button(state.factory?"Выключить автопечь":"Включить автопечь","factory","",!autoFactoryAvailable(),state.factory?"selected":"")))+
    box("Чертежи экипировки",'<div class="filter-row">'+filter+'</div>'+grid(recipes,"equipment-grid"),
      "Синтез расходует предмет предыдущего комплекта и создаёт следующий сразу на ранге 2."));
}

function renderSkills() {
  fragment("skills-content",trees.map(tree=>{
    const focused=tree.id===state.focus;
    const nodes=tree.nodes.map(([name,effect,value,...requirements],index)=>{
      const id=tree.id+index, owned=state.skills[id], locked=!requirements.every(i=>state.skills[tree.id+i]);
      return card(name,p("+"+fmt(value*100)+"% · "+effectLabels[effect])+
        (locked?p("Нужно: "+requirements.map(i=>tree.nodes[i][0]).join(", ")):"")+
        actionRow(button(owned?"Изучено":"Изучить · ✧ "+(index+1),"skill",id,owned||locked||state.insight<index+1)),owned?"active":"");
    }).join("");
    return box(tree.name,actionRow(button(focused?"Активная специализация":"Выбрать специализацию","focus",tree.id,focused,focused?"selected":""))+grid(nodes),tree.lore);
  }).join(""));
}

function renderQuests() {
  const mine=selectedQuestMine??state.active;
  const period=recurring().map(q=>{
    const unit={sold:"продано проб",refined:"партий плавки",rare:"редких проб"}[q.key];
    const claimed=state.quests[q.id].claimed;
    return card(q.name,p(unit+" · "+count(Math.min(q.target,q.progress))+" / "+q.target+" · ✧ "+q.reward)+
      progress(q.progress,q.target,q.name)+actionRow(button(claimed?"Получено":"Получить награду","claim",q.id,claimed||q.progress<q.target)));
  }).join("");
  const options=mines.map(m=>'<option value="'+m.index+'"'+(m.index===mine?" selected":"")+'>'+m.name+(m.index>state.unlocked?" · закрыта":"")+'</option>').join("");
  const local=quests.filter(q=>q.mine===mine).map(q=>{
    const done=state.quests[q.id], value=questProgress(q);
    return card(q.name,p(q.unit+" · "+count(Math.min(q.target,value))+" / "+q.target+" · ◉ "+count(q.coins)+" · ✧ "+q.insight)+
      progress(value,q.target,q.name)+actionRow(button(done?"Получено":"Получить награду","claim",q.id,done||mine>state.unlocked||value<q.target)));
  }).join("");
  fragment("quests-content",box("Периодические контракты",grid(period),"Смена дня в 00:00 UTC, смена недели в понедельник.")+
    box("Кампания · "+Object.values(state.quests).filter(value=>value===true).length+" / "+quests.length,
      '<div class="filter-row"><label for="quest-mine">Шахта</label><select id="quest-mine">'+options+'</select></div>'+grid(local,"quest-grid")));
}

function renderStats() {
  const level=levelOf(state), start=threshold(level), next=threshold(level+1), reward=prestigeReward();
  const metrics=[
    ["Добыто за экспедицию",count(state.mined)],["Добыто за всё время",count(state.total)],["Ручные удары",count(state.hits)],
    ["Критические удары",count(state.records.crit||0)],["Автоматические смены",count(state.records.autoCycles||0)],
    ["Глубина за все экспедиции",count(state.records.depthTotal||0)+" м"],["Стражи повержены",count(state.regions.reduce((a,r)=>a+r.wins,0))],
    ["Испытания завершены",count(state.records.trials||0)],["Плавки",count(state.records.refined||0)],["События",count(state.records.events||0)]
  ].map(([label,value])=>info(label,value)).join("");
  const relicCards=permanent.map(([name,lore],index)=>card(name,p(lore+" · Ранг "+(state.relics[index]||0))+
    actionRow(button("Улучшить · ✦ "+relicCost(index),"relic",index,!state.resets||state.cores<relicCost(index)||(state.relics[index]||0)>=20)))).join("");
  const achievements=badges.map(b=>{
    const done=state.earned.includes(b.id);
    return card((done?"✓ ":"◇ ")+b.name,p(b.unit+" · "+count(done?b.target:Math.min(b.target,badgeValue(b)))+" / "+count(b.target)),done?"active":"");
  }).join("");
  fragment("stats-content",'<div class="stat-metrics">'+metrics+'</div>'+
    box("Уровень "+count(level),progress(state.mined-start,next-start,"Прогресс уровня")+p("До следующего уровня: "+count(Math.ceil(next-state.mined))+" кристаллов."))+
    box("Престиж",p("Перерождений: "+count(state.resets)+" · Звёзд: "+count(state.stars)+" · Множитель ×"+fmt(1+.2*state.stars))+
      p(reward?"Доступная награда: "+count(reward)+" звёзд и столько же ядер.":count(state.mined)+" / "+count(prestigeTarget())+" кристаллов за экспедицию.")+
      actionRow(button("Начать новую экспедицию","prestige","",reward<1)))+
    box("Постоянные улучшения",grid(relicCards),"Открываются после первого перерождения. Оплачиваются ядрами.")+
    box("Достижения · "+state.earned.length+" / "+badges.length,grid(achievements),"Каждое новое достижение добавляет 0,5% к добыче. Награды за 9 исходных достижений сохранили бонус 2%."));
  renderChart();
}

function renderChart() {
  const canvas=byId("chart"), ctx=canvas.getContext("2d");
  if(!ctx) return;
  const data=state.history, max=Math.max(1,...data);
  ctx.clearRect(0,0,700,180);
  ctx.strokeStyle="#2e4644";ctx.fillStyle="#a9bfba";ctx.font="12px system-ui";
  for(let i=0;i<4;i++) {
    const y=20+i*44;
    ctx.beginPath();ctx.moveTo(67,y);ctx.lineTo(685,y);ctx.stroke();ctx.fillText(fmt(max*(1-i/3)),8,y+4,55);
  }
  if(data.length) {
    const points=data.map((n,i)=>[data.length===1?685:67+i*618/(data.length-1),152-n/max*132]);
    ctx.strokeStyle="#68edb5";ctx.lineWidth=2;ctx.beginPath();
    points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
    ctx.stroke();
    if(points.length===1) {ctx.fillStyle="#68edb5";ctx.fillRect(points[0][0]-2,points[0][1]-2,4,4);}
  }
  put(byId("chart-caption"),data.length?"Замеры каждые 10 с · минимум "+fmt(Math.min(...data))+" · максимум "+fmt(Math.max(...data))+" крист. / сек":"Первый замер появится через 10 секунд.");
}

const renders={mine:renderMine,inventory:renderInventory,craft:renderCraft,skills:renderSkills,quests:renderQuests,stats:renderStats};
function paint() {renderHeader();renders[tab]();}
function changeTab(next) {
  if(!renders[next]) return;
  tab=next;
  document.querySelectorAll(".view").forEach(view=>view.hidden=view.id!=="view-"+next);
  document.querySelectorAll("[data-tab]").forEach(button=>{
    if(button.dataset.tab===next) button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
  });
  paint();
}

function settle(instant=Date.now()) {
  recurring(instant);
  updateBadges();
  settleTrial(instant);
}

function mineClick() {
  const instant=Date.now();
  simulate(instant,document.hidden);
  recurring(instant);
  const {gain,crit,ore}=manualMine();
  settle(instant);save();paint();
  const burst=document.createElement("span");
  burst.className="gain"+(crit||ore?.rarity>=2?" rare":"");
  burst.setAttribute("aria-hidden","true");
  burst.textContent="+"+fmt(gain)+(crit?" · Крит!":"")+(ore?.rarity>=2?" · "+ore.name:"");
  const field=byId("mine-field");
  const current=field.querySelectorAll(".gain");
  if(current.length>=8) current[0].remove();
  field.append(burst);
  setTimeout(()=>burst.remove(),700);
}

function confirmAction(titleText,description,callback) {
  pendingConfirm=callback;
  put(byId("confirm-title"),titleText);
  put(byId("confirm-description"),description);
  const dialog=byId("confirm-dialog");
  dialog.returnValue="";
  dialog.showModal();
}
byId("confirm-dialog").addEventListener("close",()=>{
  const callback=pendingConfirm;
  pendingConfirm=null;
  if(byId("confirm-dialog").returnValue==="confirm") callback?.();
});

function exportFile() {
  simulate(Date.now(),document.hidden);
  save();
  const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:"application/json"}));
  const link=document.createElement("a");
  link.href=url;link.download="glubina-2-save.json";
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

byId("import-file").addEventListener("change",async event=>{
  const file=event.target.files?.[0];
  event.target.value="";
  if(!file) return;
  try {
    if(file.size>1000000) throw Error("Файл сохранения слишком большой.");
    const candidate=decodeSave(JSON.parse(await file.text()));
    confirmAction("Импорт прогресса","Это сохранение заменит текущий прогресс. Для возврата сначала экспортируйте текущую игру.",()=>{
      state=candidate;
      const amount=simulate(Date.now(),true);
      selectedQuestMine=null;
      settle();save();paint();
      announce("Сохранение импортировано"+(amount>=1?" · офлайн-доход "+count(amount):""));
    });
  } catch(error) {announce("Импорт не выполнен: "+error.message);}
});

const operations={
  machine:buyMachine, travel, equip:id=>gearAction(id,"equip"), craft:id=>gearAction(id,"craft"),
  upgrade:id=>gearAction(id,"upgrade"), combine:id=>gearAction(id,"combine"), sell:id=>sellOre(id,1),
  "sell-all":id=>sellOre(id,RESOURCE_LIMIT), refine:id=>refine(id), "refine-all":id=>refine(id,RESOURCE_LIMIT),
  focus:changeFocus,skill:buySkill,claim,relic:buyRelic,trial:()=>startTrial(),
  factory:()=>{if(!autoFactoryAvailable()) return false;state.factory=!state.factory;return true;}
};

document.addEventListener("click",event=>{
  const button=event.target.closest("button");
  if(!button||button.disabled) return;
  if(button.dataset.tab) {changeTab(button.dataset.tab);return;}
  const {action,key}=button.dataset;
  if(!action) return;
  if(action==="filter-slot") {selectedSlot=Number(key);paint();return;}
  if(action==="ore-scope") {oreScope=key;paint();return;}
  if(action==="export") {exportFile();return;}
  if(action==="choose-import") {byId("import-file").click();return;}
  if(action==="prestige") {
    confirmAction("Новая экспедиция","Кристаллы, уровень, машины и текущая глубина сбросятся. Открытые шахты, экипировка, валюты, навыки и коллекции сохранятся.",()=>{
      simulate(Date.now(),document.hidden);
      if(performPrestige()) {settle();save();paint();announce("Экспедиция перезапущена · получены звёзды и ядра");}
    });
    return;
  }
  const instant=Date.now();
  simulate(instant,document.hidden);
  recurring(instant);
  if(operations[action]?.(key)) {
    if(["claim","craft","combine","upgrade","skill","relic"].includes(action)) announce({
      claim:"Награда получена",craft:"Предмет создан",combine:"Синтез завершён",upgrade:"Ранг экипировки повышен",skill:"Навык изучен",relic:"Постоянное улучшение получено"
    }[action]);
    settle(instant);save();paint();
  }
});
document.addEventListener("change",event=>{
  if(event.target.id==="quest-mine") {selectedQuestMine=Number(event.target.value);renderQuests();}
});
for(const id of ["crystal","mine-button"]) byId(id).addEventListener("click",mineClick);
document.addEventListener("keydown",event=>{
  if(tab!=="mine"||event.code!=="Space"||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
      byId("confirm-dialog").open||event.target.closest("button,a,input,textarea,select,[contenteditable]")) return;
  event.preventDefault();
  if(!event.repeat) mineClick();
});

function tick() {
  const instant=Date.now();
  simulate(instant,hiddenBefore||instant-state.lastTick>10000);
  hiddenBefore=document.hidden;
  settle(instant);
  if(instant>=nextHistory) {
    state.history.push(output(state,"auto"));
    state.history=state.history.slice(-48);
    nextHistory=instant+10000;
  }
  if(!document.hidden) paint();
}

drawCrystal();
const offline=simulate(now,true);
settle(now);
paint();
save();
if(loaded.migrated) announce("Прогресс 1.0 перенесён");
if(offline>=1) announce("Офлайн-доход: "+count(offline)+" кристаллов");
setInterval(tick,500);
setInterval(save,5000);
document.addEventListener("visibilitychange",()=>{tick();save();});
window.addEventListener("pagehide",()=>{simulate(Date.now(),hiddenBefore);save();});
window.addEventListener("storage",event=>{
  if(event.key!==SAVE_KEY||!event.newValue) return;
  try {
    const incoming=decodeSave(JSON.parse(event.newValue));
    if(incoming.lastTick<state.lastTick) return;
    state=incoming;
    if(!document.hidden) paint();
  } catch { /* Leave the active state untouched if another tab writes invalid data. */ }
});
