const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const sources = ["content", "storage", "engine"].map(name =>
  fs.readFileSync(path.join(__dirname, "..", "js", name + ".js"), "utf8")
).join("\n");
const init = `
  let seed = 41;
  Math.random = () => {seed = (1664525*seed+1013904223)>>>0;return seed/4294967296;};
  const today = Date.now();
  let state = newGame(today);
  const announce = () => {};
`;
function run(source) {
  return JSON.parse(vm.runInNewContext(sources+init+"\nJSON.stringify((()=>{"+source+"})())"));
}
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,`${actual} != ${expected}`);

test("campaign catalog meets scope and every definition has a unique ID",()=>{
  assert.deepEqual(run(`
    return [mines.length,ores.length,gear.length,quests.length,badges.length,trees.length,
      new Set(ores.map(o=>o.id)).size,new Set(gear.map(g=>g.id)).size,new Set(badges.map(b=>b.id)).size];
  `),[12,60,44,60,75,3,60,44,75]);
});

test("v1 migration transfers production, lifetime stats, stars and known awards without resetting the offline clock",()=>{
  const result=run(`
    state=decodeSave({balance:124,mined:837,total:22200,hits:77,stars:3,resets:1,owned:{pick:3,drone:4},earned:["first","fortune"],lastTick:today-10000},today);
    return [state.version,state.balance,state.mined,state.total,state.hits,state.stars,state.resets,state.owned.pick,state.owned.drone,state.earned,
      output(state,"auto"),today-state.lastTick];
  `);
  assert.deepEqual(result.slice(0,10),[2,124,837,22200,77,3,1,3,4,["first","fortune"]]);
  near(result[10],4*1.19*1.6);
  assert.equal(result[11],10000);
});

test("ore trade, refining, equipment crafting, upgrading, synthesis and set powers use real inventory",()=>{
  const result=run(`
    state.coins=400;state.alloy=100;state.unlocked=1;state.bag={"0-0":60,"1-0":50};
    const quoteBefore=quote(ores[0],today),quoteLater=quote(ores[0],today+90000);
    const sold=sellOre("0-0",5), melted=refine("0-0",2), crafted=gearAction("gear0-0","craft");
    const upgraded=gearAction("gear0-0","upgrade"),equipped=gearAction("gear0-0","equip"),power=output(state,"manual");
    const combined=gearAction("gear1-0","combine");
    for(const id of ["gear1-0","gear1-1","gear1-2"]) {
      if(!state.gear[id]) gearAction(id,"craft");
      gearAction(id,"equip");
    }
    return [quoteBefore!==quoteLater,sold,melted,crafted,upgraded,equipped,power>1,combined,state.gear["gear0-0"]||0,
      state.gear["gear1-0"],state.regions[0].refined,state.regions[0].sold,bonuses().luck>0,bonuses().depth>.12];
  `);
  assert.deepEqual(result,[true,true,true,true,true,true,true,true,0,2,2,5,true,true]);
});

test("skill prerequisites, focus, offline cap and automated refining",()=>{
  const result=run(`
    state.insight=100;
    const locked=buySkill("engineer3"), learned=[0,1,3].every(i=>buySkill("engineer"+i));
    const inactiveBonus=bonuses().auto;
    changeFocus("engineer");
    const activeBonus=bonuses().auto;
    state.owned.drone=1;state.factory=true;state.bag["0-0"]=100;
    state.lastTick=today-12*3600000;
    const before=output(state,"auto"), earned=simulate(today,true);
    return [locked,learned,activeBonus>inactiveBonus,earned/(before*OFFLINE_LIMIT),state.records.refined>0,
      state.records.autoCycles>0,state.regions[0].best>0];
  `);
  assert.deepEqual(result,[false,true,true,.5,true,true,true]);
});

test("campaign, daily and weekly claims are one-time and a new day starts a fresh contract",()=>{
  const result=run(`
    const daily=recurring(today)[0];
    const week=recurring(today)[1];
    record(daily.key,daily.target);record(week.key,week.target);
    state.regions[0].samples=100;
    const claims=[claim("q0-1"),claim("q0-1"),claim("day"),claim("day"),claim("week"),claim("week")];
    const tomorrow=recurring(today+86400000)[0];
    return [...claims,tomorrow.progress,state.cores,state.records.contracts];
  `);
  assert.deepEqual(result,[true,false,true,false,true,false,0,2,3]);
});

test("all twelve mines can be reached, four bosses award gear, and final trials award cores",()=>{
  const result=run(`
    let attacks=0;
    const breakers=[];
    for(const m of mines) {
      if(m.index) travel(m.index);
      const region=regionNow();
      while(region.depth<m.depth || (m.boss && region.bossHp!==0)) {
        manualMine();attacks++;
        if(attacks>130000) throw Error("Campaign did not progress");
      }
      if(m.boss) breakers.push(state.gear[m.boss.id]);
    }
    const before=state.cores;
    startTrial(today);
    while(state.trial?.progress<120) manualMine();
    settleTrial(today+40000);
    return [state.unlocked,breakers,state.records.trials,state.cores-before,attacks,Object.keys(state.collection).length];
  `);
  assert.deepEqual(result.slice(0,4),[11,[1,1,1,1],1,2]);
  assert.ok(result[4]>65000 && result[4]<115000,JSON.stringify(result));
  assert.ok(result[5]>=55,JSON.stringify(result));
  console.log("base-model campaign:",result[4],"active strikes;",result[5],"ore discoveries");
});

test("prestige preserves v2 collections, exploration access, equipment and skills across export roundtrip",()=>{
  const result=run(`
    state.mined=80000;state.total=90000;state.balance=400;state.unlocked=5;state.active=5;
    state.regions[5].depth=500;state.regions[5].best=500;state.regions[5].samples=23;
    state.gear["gear0-4"]=2;state.equipped[4]="gear0-4";state.collection["0-4"]=1;state.skills.explorer0=true;
    const reward=prestigeReward();
    performPrestige(today);state.cores+=3;
    const permanent=buyRelic(0);
    state=decodeSave(JSON.parse(JSON.stringify(state)),today);
    return [reward,permanent,state.balance,state.mined,state.total,state.active,state.regions[5].depth,state.regions[5].best,
      state.regions[5].samples,state.equipped[4],state.collection["0-4"],state.skills.explorer0,state.resets,state.stars,state.relics[0]];
  `);
  assert.deepEqual(result,[2,true,0,0,90000,5,0,500,23,"gear0-4",1,true,1,2,1]);
  assert.throws(()=>run("return decodeSave({version:999},today);"),/не поддерживается/);
  assert.throws(()=>run("return decodeSave({},today);"),/обязательные поля/);
});

test("expired trials do not award cores; active vein events expire on schedule",()=>{
  assert.deepEqual(run(`
    state.active=11;state.unlocked=11;state.regions[11].wins=1;
    startTrial(today);state.trial.progress=120;settleTrial(today+76000);
    state.event={type:"vein",mine:11,end:today+80000};
    const before=activeEvent("vein");simulate(today+81000,true);
    return [state.cores,state.trial,before,state.event];
  `),[0,null,true,null]);
});

test("balance projection reaches the final boss with three play styles",()=>{
  const results=run(`
    const results=[];
    for(const [focus,minutes] of [["miner",5],["engineer",2],["explorer",3]]) {
      state=newGame(today);
      state.focus=focus;
      let clock=today, intervals=0;
      const tree=trees.find(t=>t.id===focus);
      while(!state.regions[11].wins && intervals<600) {
        recurring(clock);
        for(let i=0;i<minutes*60*1.5;i++) {
          manualMine();
          if(state.active<state.unlocked) travel(state.unlocked);
        }
        for(const q of quests) claim(q.id);
        tree.nodes.forEach((_,i)=>buySkill(tree.id+i));
        const ore=mineNow().ores[0], holdings=state.bag[ore.id]||0;
        if(holdings>18) {sellOre(ore.id,Math.floor(holdings*.3));refine(ore.id,Math.floor(holdings*.05));}
        for(const item of gear.filter(g=>g.mine===state.active && g.set!==null)) {
          if(gearAction(item.id,"craft")) gearAction(item.id,"equip");
        }
        const order=focus==="miner"?upgrades:upgrades.filter(u=>u.kind==="auto").concat(upgrades.filter(u=>u.kind==="manual"));
        for(const item of order) buyMachine(item.id);
        if(autoFactoryAvailable()) state.factory=true;
        clock+=15*60*1000;
        simulate(clock);
        updateBadges();
        intervals++;
      }
      results.push({focus, elapsedHours:intervals/4,activeHours:intervals*minutes/60,finalBoss:!!state.regions[11].wins});
    }
    return results;
  `);
  for(const entry of results) {
    assert.ok(entry.finalBoss,JSON.stringify(entry));
    assert.ok(entry.elapsedHours>=12 && entry.elapsedHours<=65,JSON.stringify(entry));
  }
  console.log("mixed-mode campaign projections:",results);
});
