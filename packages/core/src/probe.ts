import {getTraderState} from "./phoenix.js";
const authority=process.argv[2];if(!authority){console.error("Usage: pnpm probe <Phoenix authority>");process.exit(1)}
getTraderState(authority).then(x=>console.log(JSON.stringify(x,null,2))).catch(e=>{console.error(e.message);process.exit(1)});
