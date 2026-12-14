export function authoringTemplate(template: "screen" | "chart") {
  if (template === "screen") return {
    name: "작업 예제",
    icon: "LayoutDashboard",
    source: `export function activate() {
  return {
    operations: { load: () => "검토할 요청이 있습니다." },
    status: () => ({ available: true, message: "Ready" }),
    dispose() {},
  };
}\n`,
    screen: `export default function Screen({React, ui, invoke}) {
  const [task, setTask] = React.useState("");
  const [items, setItems] = React.useState([]);
  const sequence = React.useRef(0);
  async function load() {
    const attempt = ++sequence.current;
    setItems([]);
    try {
      const result = await invoke("load");
      if (attempt === sequence.current) setTask(result);
    } catch (error) {
      if (attempt === sequence.current) setItems([{id: "load:" + attempt, severity: "error", message: error.message}]);
    }
  }
  return <ui.ScreenLayout description="검토할 작업 한 건을 불러옵니다." status={<ui.Status variant="plain" tone="neutral" label={task ? "불러옴" : "준비"}/>} actions={<ui.Button variant="default" onClick={load}>작업 불러오기</ui.Button>}>
    <ui.Notifications items={items}/>
    {task ? <p>{task}</p> : <ui.EmptyState title="불러온 작업이 없습니다"/>}
  </ui.ScreenLayout>;
}\n`,
  };
  if (template === "chart") return {
    name: "측정값",
    icon: "ChartColumn",
    source: `export function activate(context) {
  return {
    operations: {
      measurements: () => [10, 18, 12, 24],
    },
    status: () => ({
      available: true,
      message: "Ready"
    }),
    dispose() {},
  };
}\n`,
    screen: `export default function Screen({React, ui, invoke, storage, saveDocument}) {
  const [kind,setKind] = React.useState("line");
  const [values,setValues] = React.useState([]), [items,setItems] = React.useState([]);
  const sequence = React.useRef(0);
  const report = (kind, error, severity = "error") => {
    const item = {id:kind+":"+(++sequence.current),message:error.message,severity};
    setItems(current => [...current.filter(item => !item.id.startsWith(kind+":")),item]);
  };
  const clear = kind => setItems(current => current.filter(item => !item.id.startsWith(kind+":")));
  React.useEffect(() => {
    let current = true;
    storage.get("chart-kind").then(value => {
      if (current && (value === "line" || value === "bar")) setKind(value);
    }).catch(e => { if (current) report("restore",e,"warning"); });
    return () => { current = false; };
  }, [storage]);
  const changeKind = value => {
    setKind(value);
    clear("settings");
    storage.set("chart-kind",value).catch(e=>report("settings",e));
  };
  const rows = values.map((value,time)=>({time,value}));
  return <ui.ScreenLayout description="시간에 따른 측정값" status={<ui.Status variant="plain" tone="neutral" label={values.length ? "불러옴" : "준비"}/>} actions={<>
      <ui.Button variant={values.length ? "outline" : "default"} onClick={()=>{clear("load");invoke("measurements").then(setValues).catch(e=>report("load",e));}}>불러오기</ui.Button>
      <ui.Button variant={values.length ? "default" : "outline"} disabled={!values.length} onClick={()=>{clear("save");saveDocument({name:"measurements.md",authoring:{title:"Measurements",inputs:[{key:"values",blocks:[{kind:"table",rows:[["Value"],...values.map(value=>[String(value)])]}]}]},open:true}).catch(e=>report("save",e));}}>문서로 저장</ui.Button>
    </>}>
    <ui.Notifications items={items}/>
    {!values.length ? <ui.EmptyState title="측정값을 불러오세요"/> : <>
    <ui.Toolbar>
      <ui.Select label="그래프" value={kind} options={[{value:"line",label:"선"},{value:"bar",label:"막대"}]} onValueChange={changeKind}/>
    </ui.Toolbar>
    <ui.Toolbar>
      <ui.SummaryCard label="합계" value={values.reduce((a,b)=>a+b,0)}/>
      <ui.SummaryCard label="측정 개수" value={values.length}/>
    </ui.Toolbar>
    <ui.Chart kind={kind} title="측정값" data={rows} xKey="time" yKey="value" baseline={15}/>
    <ui.DataTable title="측정값" rows={rows} columns={["time","value"]} labels={{time:"시점",value:"측정값"}} fields={{time:{type:"number"},value:{type:"number"}}}/>
    </>}
  </ui.ScreenLayout>;
}\n`,
  };
  throw new Error("Unknown screen template");
}
