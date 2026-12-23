import { writeFileSync } from "node:fs";
import path from "node:path";

export function writeSeriesReader(directory: string, id: string, simple = false) {
  const strings = (...keys: string[]) => ({ type: "object", required: keys,
    properties: Object.fromEntries(keys.map(key => [key, { type: "string" }])) });
  const status = strings("id", "state", "message");
  const manifest = { id, name: simple ? "Recorder" : "Stream", entry: "host.js",
    timeseriesReaders: [{ operation: "read", extensions: simple ? [".wave", ".shared"] : [".test.bin", ".shared"], definitionExtension: simple ? undefined : ".def" }],
    operations: [
      { id: "read", title: simple ? "Waveforms" : "Samples", inputSchema: strings("id", "path", ...simple ? [] : ["definition"]), outputSchema: strings("id"),
        status: { operation: "poll", input: { id: "id" } } },
      { id: "poll", inputSchema: strings("id"), outputSchema: { ...status, properties: {
        ...status.properties, state: { enum: ["running", "succeeded", "failed"] } } } },
    ] };
  writeFileSync(path.join(directory, "litzio-plugin.json"), JSON.stringify(manifest));
  writeFileSync(path.join(directory, "host.js"), `
    import {readFileSync} from "node:fs";
    export function activate(context) {
      const states = new Map();
      async function convert({id,path,definition}) {
        const groups = [
          {name:"Power stage",axis:{kind:"explicit",name:"t"},signals:[{name:"a",kind:"step",unit:"V"}]},
          {axis:{kind:"uniform",start:0,interval:0.5},signals:[{name:"b",kind:"digital"}]}
        ];
        const input = readFileSync(path, "utf8"), y = definition ? Number(readFileSync(definition)) : 3;
        if (input === "many") {
          const groups = Array.from({length:200}, (_,i)=>({
            ...(i < 2 && {name:"Auxiliary"}), axis:{kind:"uniform",start:i,interval:1},signals:[{name:"Sensor " + (i+1),kind:"analog"}]
          }));
          await context.appendTimeseries(id,{groups,group:0,rows:[[1],[2]]});
          await context.appendTimeseries(id,{group:199,rows:[[5],[6]]});
          return;
        }
        if (input === "wave") {
          groups[0].signals = [{name:"Voltage",kind:"analog",unit:"V"},{name:"Supply",kind:"analog",unit:"V"},{name:"Mode",kind:"step",unit:""}];
          groups[1].signals[0].name = "Gate";
          const rows = Array.from({length:401}, (_,i)=>[i/20, y * Math.sin(i/18), y + 0.4 * Math.cos(i/30), Math.floor(i/90) % 3]);
          await context.appendTimeseries(id,{groups,group:0,rows});
          await context.appendTimeseries(id,{group:1,rows:Array.from({length:41}, (_,i)=>[i%6<3 ? 1 : 0])});
          return;
        }
        if (input === "wide") {
          const signals = Array.from({length:257}, (_,i)=>({name:"s"+i,kind:"analog"}));
          const rows = Array(4096).fill(Array(257).fill(1));
          await context.appendTimeseries(id,{groups:[{axis:groups[1].axis,signals}],group:0,rows});
          return;
        }
        if (input === "blank" || input === "multiline") {
          groups[0].name = input === "blank" ? "  " : "First\\nSecond";
          await context.appendTimeseries(id,{groups,group:0,rows:[[0,1]]});
          return;
        }
        if (input === "duplicate") groups[1].signals[0].name = "a";
        const x = input === "duplicate" || input === "reverse" ? 1 : Number(input);
        await context.appendTimeseries(id,{groups,group:0,rows:[[0,x],[1,null]]});
        await context.appendTimeseries(id,{group:1,rows:[[1],[0]]});
        await context.appendTimeseries(id,{group:0,rows:[[input === "reverse" ? 0 : 2,y]]});
        await context.appendTimeseries(id,{group:1,rows:[[1]]});
      }
      return {status:()=>({available:true,message:"ok"}),dispose(){},operations:{
        read(input) {
          const {id}=input;
          states.set(id,"running");
          convert(input).then(()=>states.set(id,"succeeded"),()=>states.set(id,"failed"));
          return {id};
        },
        poll({id}) {return {id,state:states.get(id),message:""}}
      }};
    }`);
}
