/** Home registration: a new record module does not need a new dashboard layout. */
export const LIVING_MODULES = [
 {id:'together',title:'共度此刻',caption:'MOMENTS TOGETHER',section:'together',size:'large',recordKind:null},
 {id:'anniversary',title:'纪念日',caption:'ANNIVERSARY',section:'treasure',size:'medium',recordKind:'anniversary'},
 {id:'gift',title:'礼物馆',caption:'COLLECTION',section:'treasure',size:'medium',recordKind:'gift'},
 {id:'wish',title:'共同心愿',caption:'SHARED WISHES',section:'treasure',size:'large',recordKind:'wish'},
 {id:'task',title:'今日事项',caption:'DAILY ROUTINE',section:'daily',size:'large',recordKind:'task'},
 {id:'goal',title:'目标计划',caption:'PERSONAL GROWTH',section:'daily',size:'medium',recordKind:'goal'},
 {id:'memo',title:'随手记',caption:'LITTLE NOTES',section:'daily',size:'medium',recordKind:null},
 {id:'health',title:'健康提醒',caption:'DAILY CARE',section:'daily',size:'large',recordKind:'medicine'},
 {id:'space',title:'生活空间',caption:'MY SPACE',section:'daily',size:'medium',recordKind:'space'},
 {id:'footprint',title:'生活足迹',caption:'LITTLE MOMENTS',section:'daily',size:'large',recordKind:null},
] as const;
export type LivingRecordKind=NonNullable<typeof LIVING_MODULES[number]['recordKind']>;
export const LIVING_RECORD_KINDS=LIVING_MODULES.flatMap(m=>m.recordKind?[m.recordKind]:[]);
