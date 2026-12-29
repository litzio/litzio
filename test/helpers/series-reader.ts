import { writeFileSync } from "node:fs";
import path from "node:path";

export function writeSeriesReader(directory: string, id: string, simple = false) {
  const strings = (...keys: string[]) => ({ type: "object", required: keys,
    properties: Object.fromEntries(keys.map(key => [key, { type: "string" }])) });
  const status = strings("id", "state", "message");
  const manifest = { id, name: simple ? "Recorder" : "Stream", entry: "host.js",
    timeseriesReaders: [{ operation: "read", extensions: simple ? [".wave", ".shared"] : [".test.bin", ".shared", ".csv"], definitionExtension: simple ? undefined : ".def" }],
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
        if (input === "mixed") {
          const groups = [["A","A.Status","A.Status.Vout"],["B","B.Status","B.Status.Vout"],
            ["A","Shared","First"],["B","Shared","Second"],[undefined,"A.Other","Other"]]
            .map(([parent,name,signal])=>({parent,name,axis:{kind:"uniform",start:0,interval:1},signals:[{name:signal,kind:"analog"}]}));
          for (let group=0; group<groups.length; group++) {
            // The middle sample falls between the default cursors.
            await context.appendTimeseries(id,{...(!group && {groups}),group,rows:[[group],[group+1],[group+2]]});
          }
          return;
        }
        if (input === "many") {
          const groups = Array.from({length:200}, (_,i)=>({
            ...(i < 2 && {name:"Auxiliary"}), axis:{kind:"uniform",start:i,interval:1},signals:[{name:"Sensor " + (i+1),kind:"analog"}]
          }));
          await context.appendTimeseries(id,{groups,group:0,rows:[[1],[2]]});
          await context.appendTimeseries(id,{group:199,rows:[[5],[6]]});
          return;
        }
        if (input === "wave" || path.endsWith(".csv")) {
          groups[0].signals = [{name:"Voltage",kind:"analog",unit:"V"},{name:"Supply",kind:"analog",unit:"V"},
            {name:"Mode",kind:"step",unit:"",valueNames:[
              {value:1,name:"은하 모의 시험대 반복 운전 안정성 확인 시험 01 구간 · 저속 회전"},
              {value:2,name:"은하 모의 시험대 반복 운전 안정성 확인 시험 02 구간 · 고속 회전"}
            ]}];
          groups[1].signals[0] = {name:"Gate",kind:"digital",valueNames:[{value:1,name:"열림"}]};
          const rows = Array.from({length:401}, (_,i)=>[i/20, y * Math.sin(i/18), y + 0.4 * Math.cos(i/30), Math.floor(i/90) % 3]);
          await context.appendTimeseries(id,{groups,group:0,rows});
          await context.appendTimeseries(id,{group:1,rows:Array.from({length:41}, (_,i)=>[i%6<3 ? 1 : 0])});
          return;
        }
        if (input === "names") {
          const sensors = ["Main_HighSideCurrentGain","Main_HighSideCurrentOffset","Main_HighSideVoltageGain","Main_HighSideVoltageOffset","Aux_LowSideCurrentGain","Aux_LowSideCurrentOffset","Aux_LowSideVoltageGain","Aux_LowSideVoltageOffset","Aux_BusVoltageScale","Enable"];
          const states = ["StateMachine_OperatingPhase","FaultLatch_PrimaryOverCurrent","FaultLatch_SecondaryOverVoltage","ControlLoop_DeratingLevel","ControlLoop_TargetCurrent","Enable"];
          const temperatures = Array.from({length:8}, (_,i)=>"Plate_Temperature_"+(i+1));
          const groups = [["Bench_Tx04_CalibrationSensors","BENCH_CAL_TX04_",sensors],["Bench_DetailStatus","BENCH_DET_",states],["Bench_Thermal","",temperatures]]
            .map(([name,prefix,names])=>({name,axis:{kind:"uniform",start:0,interval:0.1},signals:names.map(signal=>({name:name+"."+prefix+signal,kind:"analog",...(signal.includes("Voltage") && {unit:"V"})}))}));
          await context.appendTimeseries(id,{groups,group:0,rows:Array.from({length:201}, (_,i)=>sensors.map((_,j)=>j + Math.sin(i/(12+j))))});
          for (const group of [1,2]) await context.appendTimeseries(id,{group,rows:Array.from({length:201}, (_,i)=>groups[group].signals.map((_,j)=>j + group * Math.cos(i/(15+j))))});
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
