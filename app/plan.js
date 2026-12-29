// 素日的训练计划。4 周一个周期：第 1、3 周是单周，第 2 周是双周，第 4 周减量（按双周练，重量九折、每个动作少一组）。
// 一个位置写成 [单周, 双周] 就是隔周轮换；只写一个就每周都一样（主项固定，方便看进步）。
// w 起始重量（kg，哑铃写单只），r 次数，s 组数；step 做满两次后加多少，drop 连续两次没做满退多少。
// main: 主项。from: 只看这天之后的记录算进度（换计划时重新起步）。
// ramp: 热身组，按第一组正式重量的比例算（0 表示空杆 20kg）；主项和推肩爬坡，FEEL 是换了发力方式的第二个复合动作先来一组试重。
// warm: 通用热身，按当天练的部位配；写成 [动作, 一句做法] 就在下面显示一行小字。
// bw: 自重或计时动作，做满了加 inc（默认 1），最多到 max（默认 12）。u: 次数的单位（米、秒）；each: 每侧。
// 辅助动作同一个 id 共用记录：上周实际练到多少，这次就接着多少。
// act: 轻的稳定动作，显示在「热身」里（2026-12-28 起，以前放最后老是没做）。
// ss: 同一天里 ss 相同的相邻两个动作轮着做：做一组 A，歇 30 秒做一组 B，再按 rest 休息。
// 每周的具体重量可以在 coach.json 的 weeks 里按「那周的周一 → 动作 id → {w,r,s}」写死，优先于自动算的；每周总结也写在 coach.json 的 reviews。
// stack: 龙门架、插销器械这类片重不规则的动作。重量直接填实际数字，下次接着上次填的，不自动加；连续两次做满只提示"该加一片了"。
export const START = "2026-10-19";   // 新计划第 1 周的周一
export const SWITCH = "2026-10-16";  // 从这天起按新计划练（10-16 到 10-18 按单周先练）
// 临时插一周：键是那周的周一，值是这周按第几周的动作练（不减量）。插的这周不算进周期，后面的周整体往后顺一周。
// 12-07 这周本来是第 4 周减量，改成正常练双周；减量挪到 12-14 那周（出去玩），12-21 起重新第 1 周。
// 值也可以写成 { wk, deload:true, label }：这周按第 wk 周的动作练、重量九折少一组，同样不算进周期。
// 12-21 这周是冰岛回来的回归周（走之前多练了一周，又停了 10 天）：按第 1 周的动作、九折、少一组；12-28 起才是新周期第 1 周。
export const EXTRA = { "2026-12-07": 2, "2026-12-21": { wk:1, deload:true, label:"回归周　九折、少一组" } };

// 某一天临时换练法：键是日期，值是 PLAN 里的名字，只影响那一天。练别的里还能换回原来的。
// 12-25 只能去公寓楼里的小健身房（只有哑铃），下肢 B 换成哑铃版。
export const DAY = { "2026-12-25": "lowBflat" };

const UP = 2.5, LOW = 5, DB = 2;
const RAMP = [[0,10],[.5,5],[.7,3],[.85,1]];
const FEEL = [[.6,6]];   // 试重一组：正式重量的 6 成做 6 个

// 轻的稳定动作（放热身里）
const deadbug = { id:"deadbug", n:"死虫", w:0, r:10, s:2, rest:30, step:0, drop:0, bw:true, max:15, each:true, act:true, alt:[["鸟狗",0,10,2]] };
const abwheel = { id:"abwheel", n:"跪姿健腹轮", w:0, r:8, s:2, rest:45, step:0, drop:0, bw:true, max:12, act:true, cue:"先滚近一点，腰别塌", alt:[["死虫",0,10,2]] };
const copen   = { id:"copen", n:"哥本哈根侧桥", w:0, r:20, s:2, rest:30, step:0, drop:0, bw:true, inc:5, max:40, u:"秒", rs:5, each:true, act:true, cue:"上面的腿架在凳子上，太难就膝盖架上去", alt:[["侧桥",0,30,2]] };
const slrdl   = { id:"slrdl", n:"单腿罗马尼亚硬拉", w:12, r:8, s:2, rest:30, step:DB, drop:DB, each:true, act:true, alt:[["单腿臀桥",0,12,2]] };
const pallof  = { id:"pallof", n:"Pallof 推", w:7.5, r:10, s:2, rest:30, step:UP, drop:UP, each:true, stack:true, act:true, alt:[["弹力带 Pallof 推",0,12,2]] };
const chop    = { id:"chop", n:"绳索伐木", w:7.5, r:10, s:2, rest:30, step:UP, drop:UP, each:true, stack:true, act:true, cue:"从高往低斜拉，转上背，腰别拧", alt:[["Pallof 推",7.5,10,2]] };
const birddog = { id:"birddog", n:"鸟狗", w:0, r:8, s:2, rest:30, step:0, drop:0, bw:true, max:12, each:true, act:true, cue:"手脚伸直停 2 秒，腰不动", alt:[["死虫",0,10,2]] };
const sidepl  = { id:"sidepl", n:"侧桥", w:0, r:30, s:2, rest:30, step:0, drop:0, bw:true, inc:5, max:45, u:"秒", rs:5, each:true, act:true, alt:[["鸟狗",0,8,2]] };
// 两天共用的附项
const legext  = { id:"legext", n:"腿屈伸", w:59, r:12, s:2, rest:60, step:LOW, drop:5, stack:true, ss:"a", alt:[["单腿腿屈伸",20,12,2]] };
const legcurl = { id:"legcurl", n:"坐姿腿弯举", w:59, r:12, s:2, rest:60, step:LOW, drop:5, stack:true, ss:"a", alt:[["俯卧腿弯举",40,12,2]] };
const latraise = { id:"latraise", n:"哑铃侧平举", w:12, r:15, s:2, rest:60, step:DB, drop:DB, ss:"a", alt:[["绳索侧平举",6.8,15,2]] };
const bss = { id:"bss", n:"保加利亚分腿蹲", w:18, r:8, s:3, rest:90, step:DB, drop:DB*2, ramp:FEEL, alt:[["哑铃箭步蹲",14,10,3]] };

export const PLAN = {
  // 2026-12-28 重排：稳定动作进热身；主项第一；每周横拉、竖拉各一次；深蹲和硬拉的动作每周各练两次；最后两个小动作轮着做
  upA: {
    name: "上肢 A", mins: 60,
    warm: ["划船机　5 分钟",
      ["侧卧开书　8 次每侧", "侧躺压住膝盖，上面的手往后打开"],
      "弹力带肩外旋　15 次每侧"],
    ex: [
      [ deadbug, abwheel ],
      { id:"bench", n:"卧推", w:90, r:5, s:3, rest:180, step:UP, drop:5, main:true, ramp:RAMP, from:SWITCH,
        alt:[["史密斯卧推",80,6,3],["哑铃卧推",34,8,3]] },
      [ { id:"csdbrow", n:"胸托哑铃划船", w:52, r:10, s:3, rest:120, step:DB, drop:DB*2, ramp:FEEL, alt:[["器械划船",60,10,3],["单臂哑铃划船",30,10,3]] },
        { id:"pulldown", n:"高位下拉", w:68, r:10, s:3, rest:120, step:LOW, drop:5, stack:true, ramp:FEEL, alt:[["器械下拉",60,10,3]] } ],
      [ { id:"farmer", n:"农夫行走", w:32, r:30, s:2, rest:90, step:DB, drop:DB*2, u:"米", rs:5, alt:[["六角杠行走",80,30,2]] },
        { id:"suitcase", n:"手提箱行走（单手）", w:28, r:30, s:2, rest:60, step:DB, drop:DB*2, u:"米", rs:5, each:true, alt:[["单手壶铃行走",24,30,2]] } ],
      [ latraise,
        { id:"cablelat", n:"绳索侧平举", w:6.8, r:15, s:2, rest:60, step:UP, drop:UP, stack:true, ss:"a", alt:[["哑铃侧平举",12,15,2]] } ],
      { id:"ohext", n:"绳索过头臂屈伸", w:20, r:12, s:2, rest:60, step:UP, drop:5, stack:true, ss:"a", alt:[["绳索下压",30,12,2]] }
    ]
  },
  lowA: {
    name: "下肢 A　深蹲", mins: 60,
    warm: ["单车　5 分钟",
      ["90/90 换腿　8 次每侧", "坐地两腿弯成 90 度，膝盖左右来回倒"],
      ["靠墙脚踝前推　10 次每侧", "脚跟踩实，膝盖往前碰墙"]],
    ex: [
      [ copen, slrdl ],
      { id:"squat", n:"深蹲", w:115, r:5, s:3, rest:180, step:UP, drop:5, main:true, ramp:RAMP, from:SWITCH,
        alt:[["史密斯深蹲",100,6,3],["哈克深蹲",90,8,3]] },
      { id:"rdl", n:"罗马尼亚硬拉", w:85, r:8, s:3, rest:150, step:UP, drop:5, ramp:FEEL, alt:[["哑铃罗马尼亚硬拉",28,10,3]] },
      legext,
      { id:"calf", n:"站姿提踵", w:100, r:12, s:2, rest:60, step:LOW, drop:5, stack:true, ss:"a", alt:[["腿举机提踵",100,15,2]] }
    ]
  },
  upB: {
    name: "上肢 B", mins: 60,
    warm: ["划船机　5 分钟",
      ["泡沫轴胸椎伸展　8 次", "轴横在上背，抱头往后仰"],
      "弹力带面拉　15 次"],
    ex: [
      [ pallof, chop ],
      { id:"ohpdb", n:"坐姿哑铃推肩", w:30, r:8, s:3, rest:150, step:DB, drop:DB*2, ramp:[[.5,8],[.75,4]],
        alt:[["器械推肩",45,10,3]] },
      [ { id:"pullup", n:"引体向上", w:0, r:10, s:3, rest:120, step:0, drop:0, bw:true, ramp:FEEL, alt:[["高位下拉",68,10,3]] },
        { id:"macrow", n:"器械划船", w:65, r:10, s:3, rest:120, step:LOW, drop:5, stack:true, ramp:FEEL, alt:[["胸托 T 杠划船",50,10,3]] } ],
      [ { id:"incdb", n:"上斜哑铃卧推", w:32, r:8, s:3, rest:90, step:DB, drop:DB*2, alt:[["上斜史密斯卧推",70,8,3]] },
        { id:"incmac", n:"器械上斜推胸", w:95, r:10, s:3, rest:90, step:LOW, drop:5, stack:true, alt:[["上斜哑铃卧推",32,8,3]] } ],
      [ { id:"revfly", n:"器械反向飞鸟", w:35, r:15, s:2, rest:60, step:LOW, drop:5, stack:true, ss:"a", alt:[["绳索面拉",20,15,2]] },
        latraise ],
      [ { id:"curl", n:"哑铃弯举", w:16, r:10, s:2, rest:60, step:DB, drop:DB, ss:"a", alt:[["绳索弯举",22.5,12,2]] },
        { id:"cablecurl", n:"绳索弯举", w:22.5, r:12, s:2, rest:60, step:UP, drop:5, stack:true, ss:"a", alt:[["哑铃弯举",16,10,2]] } ]
    ]
  },
  lowB: {
    name: "下肢 B　硬拉", mins: 60,
    warm: ["单车　5 分钟",
      ["最伟大拉伸　5 次每侧", "弓步，手肘往下压，再转身开胸"],
      ["空杆罗马尼亚硬拉　10 次", "屁股往后推，杠贴着腿到膝下"]],
    ex: [
      [ birddog, sidepl ],
      { id:"dead", n:"硬拉", w:115, r:5, s:3, rest:180, step:UP, drop:5, main:true, ramp:[[.5,5],[.7,3],[.85,1]], from:SWITCH,
        alt:[["六角杠硬拉",120,5,3]] },
      [ bss,
        { id:"psquat", n:"暂停深蹲", w:90, r:5, s:3, rest:120, step:UP, drop:5, ramp:FEEL, cue:"蹲到底停 2 秒再起", alt:[["腿举",120,10,3]] } ],
      legcurl,
      [ { id:"legraise", n:"悬垂举腿", w:0, r:14, s:2, rest:60, step:0, drop:0, bw:true, max:15, ss:"a", alt:[["绳索卷腹",40,15,2]] },
        { id:"cablecrunch", n:"绳索卷腹", w:40, r:15, s:2, rest:60, step:LOW, drop:5, stack:true, ss:"a", alt:[["悬垂举腿",0,12,2]] } ]
    ]
  },
  // 公寓小健身房版的下肢 B：只有哑铃。哑铃硬拉比杠铃轻很多，所以多写一组（回归周、减量周会自动少一组）
  lowBflat: {
    name: "下肢 B　公寓版", mins: 40,
    warm: ["开合跳加高抬腿　3 分钟",
      ["最伟大拉伸　5 次每侧", "弓步，手肘往下压，再转身开胸"],
      ["徒手罗马尼亚硬拉　10 次", "屁股往后推，手贴着腿到膝下"],
      "臀桥　12 次"],
    ex: [
      { id:"dbrdl", n:"哑铃罗马尼亚硬拉", w:28, r:10, s:4, rest:120, step:DB, drop:DB*2, ramp:[[.5,8],[.75,4]],
        alt:[["单腿硬拉（每侧）",20,8,3]] },
      bss,
      { id:"hamwalk", n:"臀桥脚跟走步", w:0, r:8, s:2, rest:60, step:0, drop:0, bw:true, cue:"屁股抬着，脚跟小步走远再走回来", alt:[["单腿提踵（每侧）",14,12,1]] },
      { id:"lyraise", n:"仰卧举腿", w:0, r:15, s:2, rest:60, step:0, drop:0, bw:true, max:20, alt:[["悬垂举腿",0,12,1]] },
      deadbug
    ]
  },
  easy:   { name: "休息或轻松有氧", cardio: "想动就慢走或单车　30 分钟" },
  cardio: { name: "有氧", cardio: ["轻松跑或单车　30 分钟", "走 3 分钟、快跑 2 分钟　来回 4 轮"] },
  rest:   { name: "休息" },

  // 旧计划（10-12 那一周用的），新计划开始前还按它显示，之后不再用
  push: {
    name: "上肢推", mins: 70,
    warm: ["划船机　5 分钟", "弹力带肩外旋　2 × 15"],
    ex: [
      { id:"bench", n:"卧推", w:95, r:5, s:3, rest:180, step:UP, drop:5, main:true, ramp:RAMP, alt:[["史密斯卧推",85,6,3],["哑铃卧推",36,8,3]] },
      { id:"incdb", n:"上斜哑铃卧推", w:30, r:8, s:3, rest:120, step:DB, drop:DB*2, alt:[["上斜史密斯卧推",70,8,3],["器械上斜推胸",50,10,3]] },
      { id:"ohpdb", n:"坐姿哑铃推肩", w:24, r:8, s:3, rest:120, step:DB, drop:DB*2, alt:[["器械推肩",45,10,3]] },
      { id:"latraise", n:"哑铃侧平举", w:10, r:15, s:3, rest:90, step:DB, drop:DB, alt:[["绳索侧平举",7.5,15,3]] },
      { id:"pushdown", n:"绳索下压", w:30, r:12, s:3, rest:90, step:UP, drop:5, stack:true, alt:[["绳索过头臂屈伸",25,12,3]] }
    ]
  },
  knee: {
    name: "下肢膝主导", mins: 70,
    warm: ["单车　5 分钟", "徒手深蹲　2 × 10"],
    ex: [
      { id:"squat", n:"深蹲", w:125, r:5, s:3, rest:180, step:LOW, drop:5, main:true, ramp:RAMP, alt:[["史密斯深蹲",110,6,3],["哈克深蹲",100,8,3]] },
      { id:"legpress", n:"腿举", w:180, r:10, s:3, rest:120, step:10, drop:10, alt:[["哈克深蹲",100,10,3]] },
      { id:"bss", n:"保加利亚分腿蹲", w:16, r:8, s:3, rest:90, step:DB, drop:DB*2, alt:[["哑铃箭步蹲",16,10,3]] },
      { id:"legext", n:"腿屈伸", w:50, r:12, s:3, rest:90, step:LOW, drop:5, stack:true, alt:[["单腿腿屈伸",25,12,3]] },
      { id:"calf", n:"站姿提踵", w:80, r:12, s:3, rest:60, step:LOW, drop:5, stack:true, alt:[["坐姿提踵",50,15,3]] }
    ]
  },
  pull: {
    name: "上肢拉", mins: 65,
    warm: ["划船机　5 分钟", "弹力带面拉　2 × 15"],
    ex: [
      { id:"bbrow", n:"杠铃划船", w:70, r:8, s:3, rest:150, step:UP, drop:5, main:true, ramp:[[.55,8],[.75,5]], alt:[["器械划船",70,10,3],["T 杠划船",50,8,3]] },
      { id:"pullup", n:"引体向上", w:0, r:8, s:3, rest:120, step:0, drop:0, bw:true, alt:[["高位下拉",65,10,3]] },
      { id:"cablerow", n:"坐姿绳索划船", w:60, r:10, s:3, rest:90, step:LOW, drop:5, alt:[["单臂哑铃划船",32,10,3]] },
      { id:"facepull", n:"绳索面拉", w:25, r:15, s:3, rest:60, step:UP, drop:5, alt:[["器械反向飞鸟",40,15,3]] },
      { id:"curl", n:"哑铃弯举", w:14, r:10, s:3, rest:90, step:DB, drop:DB, alt:[["绳索弯举",25,12,3]] }
    ]
  },
  hip: {
    name: "下肢髋主导", mins: 70,
    warm: ["单车　5 分钟", "臀桥　2 × 12"],
    ex: [
      { id:"dead", n:"硬拉", w:125, r:5, s:3, rest:180, step:LOW, drop:5, main:true, ramp:[[.5,5],[.7,3],[.85,1]], alt:[["六角杠硬拉",130,5,3]] },
      { id:"rdl", n:"罗马尼亚硬拉", w:90, r:8, s:3, rest:150, step:LOW, drop:5, alt:[["哑铃罗马尼亚硬拉",30,10,3]] },
      { id:"hipthrust", n:"杠铃臀推", w:100, r:10, s:3, rest:120, step:LOW, drop:5, alt:[["器械臀推",80,12,3]] },
      { id:"legcurl", n:"坐姿腿弯举", w:45, r:12, s:3, rest:90, step:LOW, drop:5, stack:true, alt:[["俯卧腿弯举",40,12,3]] },
      { id:"legraise", n:"悬垂举腿", w:0, r:12, s:3, rest:60, step:0, drop:0, bw:true, alt:[["绳索卷腹",40,15,3]] }
    ]
  }
};

// 周日 0 … 周六 6
export const BY_DAY  = { 0:"rest", 1:"upA", 2:"lowA", 3:"easy", 4:"upB", 5:"lowB", 6:"cardio" };
export const PICK    = ["upA", "lowA", "upB", "lowB", "cardio"];
export const OLD_DAY = { 0:"rest", 1:"push", 2:"knee", 3:"easy", 4:"pull", 5:"hip", 6:"cardio" };
export const OLD_PICK = ["push", "knee", "pull", "hip", "cardio"];

// 2026-12-28 换掉、不再排的动作，只留名字给以前的记录用
export const RETIRED = { hipabd:"器械臀外展", scalf:"坐姿提踵", goblet:"高脚杯持握行走" };
