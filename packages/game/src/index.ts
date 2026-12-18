// @vanguard/game — composition layer between formats and sim.
// Hosts: RulesDb -> SimGameRules adaptation, map -> SimMapData adaptation,
// and scenario setup. Modules are added by the build workflows.

export * from './toSimRules.js';
export * from './toSimMap.js';
export * from './fixture.js';
export * from './bot/index.js';
