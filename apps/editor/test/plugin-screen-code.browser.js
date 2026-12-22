async (page, {brand, expect, screenshots, openFolderPicker, openPath, pluginFixture, withBlockHover, enableFolderTrash, clickAndWaitForPageClose}) => {
  const images = [{key:'chart',mime:'image/png',base64:'iVBORw0KGgoAAAANSUhEUgAABkAAAAEsCAIAAAAU/+hfAAAIVElEQVR4nO3YMREAIBDAsJeIMOQgEAesdMhdBHTurH0AAAAAIGu+FwAAAADAg4EFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQJqBBQAAAECagQUAAABAmoEFAAAAQNoFRm1br2cB3d0AAAAASUVORK5CYII='},{key:'tall',mime:'image/png',base64:'iVBORw0KGgoAAAANSUhEUgAAAUAAAAPACAIAAADL3TcMAAALiElEQVR4nO3Vsa2lQBBFwc+KBIkF+1nYxEI6ZIBFDpsDxoyOVJXAbeeol/t5/4Cmf7MPAL4TMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhbB22tP3OYVsw3XXsA1Z8YAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwpb7eWffAHzkA0OYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYeuwpe13DtuC6a5jH7DiA0OYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAELbczzv7BuAjHxjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCFuHLW2/c9gWTHcd+4AVHxjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChrDlft7ZNwAf+cAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ9g6bGn7ncO2YLrr2Aes+MAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQt9/POvgH4yAeGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMLWYUvb7xy2BdNdxz5gxQeGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFsuZ939g3ARz4whAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBC2DlvafuewLZjuOvYBKz4whAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhy/28s28APvKBIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoawddjS9juHbcF017EPWPGBIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIW+7nnX0D8JEPDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCErcOWtt85bAumu459wIoPDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFD2HI/7+wbgI98YAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhbB22tP3OYVsw3XXsA1Z8YAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwpb7eWffAHzkA0OYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzA8Nf1HwNvPUEdW5zGAAAAAElFTkSuQmCC'}];
  const complexLatex = String.raw`\begin{aligned}\frac{\sum_{i=1}^{n} i^2}{\sqrt{1+x^2}} &= \left(\frac{x+1}{x-1}\right)^2 \\ \int_0^1 \frac{t^2}{1+t^4}\,dt &= \frac{\pi}{4} \\ A &= \begin{pmatrix}1&2\\3&4\end{pmatrix}\end{aligned}`;
  let crash = false, cleanup = false, enabled = true, revision = 1, calls = 0;
  let sharedMode = false;
  const sharedCode = () => `export default function(React){return function Screen({ui}) {
    const [narrow,setNarrow]=React.useState(false);
    return React.createElement(ui.ScreenLayout,{width:narrow?'narrow':'full',status:React.createElement(ui.Status,{tone:'ok',label:'연결됨'}),actions:React.createElement(ui.Button,{onClick:()=>setNarrow(v=>!v)},'폭 바꾸기')},
      React.createElement(ui.Section,{title:'측정 정보'},React.createElement(ui.Row,{kind:'fact',label:'측정 개수'},1234),React.createElement(ui.Row,{kind:'fact',label:'저장 위치'},React.createElement('code',null,'/documents/research/measurements/report.md'))),
      React.createElement(ui.Row,{label:'문서 작업'},React.createElement(ui.Button,null,'열기'),React.createElement(ui.Button,null,'검사')),
      React.createElement(ui.Status,{tone:'progress',variant:'plain',label:'처리 중'}));}}`;
  let emptyMode = false;
  let documentMode = false, documentPath = "", documentRevision = "", tableCell = [], firstCell = [], firstPath = [], lastPath = [], complexPath = [], definitionPath = [], callPath = [];
  let operationFailure = false;
  const baselineCode = () => `export default function(React){return function Screen({ui,invoke,saveDocument,confirm}) {const [selected,setSelected]=React.useState(),[choice,setChoice]=React.useState('all');const [value,setValue]=React.useState('Ready');React.useEffect(()=>()=>{if(${cleanup})throw Error('Fixture cleanup failure');},[]);if(${crash})throw Error('Fixture screen failure');return React.createElement(ui.ScreenLayout,{title:'Measurements'},React.createElement(ui.Toolbar,null,React.createElement('label',null,'Threshold',React.createElement(ui.Input,{'aria-label':'Threshold',defaultValue:15})),React.createElement(ui.Select,{label:'Display',value:choice,onValueChange:setChoice,options:[{value:'all',label:'All'},{value:'recent',label:'Recent'}]}),React.createElement(ui.Button,{variant:'destructive',onClick:()=>confirm({title:'Clear measurements?',message:'Remove loaded values.',confirmLabel:'Clear'}).then(v=>setValue(String(v))).catch(e=>{window.__confirmationAborted=e.name;setValue(e.name)})},'Clear measurements'),React.createElement(ui.Button,{onClick:()=>invoke('measurements',{}).then(v=>setValue(JSON.stringify(v))).catch(e=>setValue(e.code+': '+e.message))},'Load measurements'),React.createElement(ui.Button,{variant:'default',onClick:()=>saveDocument({name:'screen-result.md',authoring:{title:'Saved measurements',inputs:[{key:'values',blocks:[{kind:'table',label:'values',caption:[{kind:'strong',children:[{kind:'text',text:'Measured values'}]}],rows:[Array.from({length:12},(_,i)=>'Column '+(i+1)),[...Array.from({length:11},(_,i)=>'Source '+(i+1)),[{kind:'math',value:'18'}]],[...Array.from({length:11},(_,i)=>'Other '+(i+1)),'24']]},{kind:'figure',imageAsset:'chart',imageAlt:'Chart',caption:'Saved chart'},{kind:'equation',latex:'E=mc^2',label:'energy'},{kind:'paragraph',content:[{kind:'text',text:'See '},{kind:'reference',role:'eq',label:'energy'}]},{kind:'equation',latex:'a^2+b^2=c^2',label:'simple'},{kind:'footnote',label:'evidence',text:'Definition after the body.'},{kind:'figure',imageAsset:'tall',imageAlt:'Delayed height',caption:'Late image'},...Array.from({length:400},(_,i)=>i===90?{kind:'equation',latex:${JSON.stringify(complexLatex)},label:'complex'}:i===110?{kind:'paragraph',content:[{kind:'text',text:'Evidence call '},{kind:'footnote',label:'evidence'}]}:({kind:'paragraph',text:'Fixed sample block '+i+' — Context makes this paragraph wrap when the comparison pane becomes narrow.'}))]}]},images:${JSON.stringify(images)},open:true}).then(v=>setValue('Saved')).catch(e=>setValue(e.message))},'Save document')),React.createElement(ui.Toolbar,null,React.createElement(ui.SummaryCard,{label:'Count',value:5,description:'Loaded measurements'}),React.createElement(ui.SummaryCard,{label:'Total',value:80})),React.createElement(ui.Chart,{title:'Measurements',data:[10,18,12,24,16].map((value,i)=>({time:'00:0'+i,value})),xKey:'time',yKey:'value'}),React.createElement(ui.DataTable,{title:'Measurements',rowKey:'time',selectedKey:selected,onSelectRow:r=>setSelected(r.time),columns:['time','value'],fields:{time:{type:'string',linkField:'url'},value:{type:'number'}},rows:[10,18,12,24,16].map((value,i)=>({time:'00:0'+i,value,url:'https://example.test/'+i}))}),React.createElement('details',null,React.createElement('summary',null,'Details'),React.createElement('output',{'data-revision':${revision}},value)));}}`;
  let interactions = false, actionPath = '';
  let frameMode = false;
  const frameCode = () => `export default function(React){return function Screen({ui}) {const [step,setStep]=React.useState(0);return React.createElement(ui.ScreenLayout,{width:'narrow',description:'Convert source PDFs into readable results.',status:React.createElement(ui.Status,{tone:step===1?'progress':'ok',label:step===1?'Converting':'Service connected'}),actions:step>0&&React.createElement(ui.Button,{variant:step===2?'default':'outline',onClick:()=>setStep(step===1?2:0)},step===1?'Finish conversion':'Convert another PDF')},React.createElement(ui.Steps,{steps:['Choose files','Convert','Result'],current:step}),step===0?React.createElement(ui.EmptyState,{title:'Choose PDFs to convert',description:'Choose a source inside the opened folder.',action:React.createElement(ui.Button,{variant:'default',onClick:()=>setStep(1)},'Choose PDF')}):step===1?React.createElement(ui.Progress,{value:0.65,label:'Converting source.pdf — 27 of 42 pages'}):React.createElement(ui.SummaryCard,{label:'Converted documents',value:2,description:'Results are ready to inspect.'}),React.createElement('details',null,React.createElement('summary',null,'Source details'),...Array.from({length:60},(_,i)=>React.createElement('p',{key:i},'Source details '+(i+1)))));}}`;
  let probeMode = true;
  let unsavedMode = true;
  let watchFiles = false;
  const revisionCode = `export default function Screen({React,ui,invoke,storage,channel,fileOpen,setCurrentFile,currentFileRevision}) {
    const h = React.createElement;
    const [file,setFile] = React.useState(fileOpen?.path);
    const [loaded,setLoaded] = React.useState();
    const [saving,setSaving] = React.useState(false);
    const [revisionBeforeSave,setRevisionBeforeSave] = React.useState();
    const [viewRange,setViewRange] = React.useState();
    const [signals,setSignals] = React.useState(0);
    React.useEffect(() => {
      let active = true;
      const read = () => storage.get('view-range').then(range => { if (active) setViewRange(range ?? 'Default'); });
      const stop = channel.subscribe(message => {
        if (message?.type !== 'view-changed') return;
        setSignals(count => count + 1);
        void read();
      });
      void read();
      return () => { active = false; stop(); };
    }, [storage,channel]);
    React.useEffect(() => {
      if (!file) return;
      let active = true;
      invoke('read-measurement',{file}).then(revision => { if (active) setLoaded(revision); });
      return () => { active = false; };
    }, [file]);
    const observed = currentFileRevision?.path === file ? currentFileRevision?.revision : undefined;
    React.useEffect(() => {
      if (observed !== undefined && observed !== revisionBeforeSave) setRevisionBeforeSave(undefined);
    }, [observed, revisionBeforeSave]);
    const status = saving ? 'Saving' : !loaded || observed === undefined ? 'Waiting'
      : observed === loaded || observed === revisionBeforeSave ? 'Current' : 'Changed';
    const save = async () => {
      setSaving(true);
      try {
        const revision = await invoke('save-measurement',{file});
        setRevisionBeforeSave(loaded);
        setLoaded(revision);
      }
      finally { setSaving(false); }
    };
    return h(ui.ScreenLayout,null,
      !file && h(ui.Button,{onClick:()=>{
        invoke('update-view',{range:'not in report'}).catch(()=>{});
        throw new Error('Fixture button failure');
      }},'Trigger measurement errors'),
      !file && h(ui.Button,{onClick:()=>{ const file = ${JSON.stringify(pluginFixture.measurementPath)}; setCurrentFile(file); setFile(file); }},'Watch measurement'),
      file && h(ui.Button,{onClick:save},'Save measurement'),
      h('output',{'aria-label':'Measurement revision','data-revision':observed},status),
      h('output',{'aria-label':'View range','data-signals':signals},viewRange));
  }`;
  const unsavedCode = `export default function(React){return function Screen({ui,language,setUnsaved,pickPath,storage}) {
    const h = React.createElement;
    const [label,setLabel] = React.useState('');
    const [dirty,setDirty] = React.useState(false);
    const [response,setResponse] = React.useState('none');
    const saves = {
      none: undefined,
      choose: async () => Boolean(await pickPath({kind:'newFile',extension:'.csv',title:'Save measurement',defaultName:'measurement'})),
      decline: () => false,
      fail: () => { throw new Error('Measurement could not be saved.'); },
      succeed: () => true,
      wait: async () => { await storage.set('measurement',label); return true; },
    };
    React.useLayoutEffect(() => { setUnsaved?.(dirty,{save:saves[response]}); });
    const fieldName = language === 'ko' ? '측정 이름' : 'Measurement name';
    return h(ui.ScreenLayout,null,
      h('label',null,fieldName,h(ui.Input,{value:label,'data-reports-unsaved':typeof setUnsaved === 'function',onChange:event=>{setLabel(event.target.value);setDirty(true);}})),
      label && h(ui.Select,{label:'Save response',value:response,
        options:[['none','No save'],['choose','Choose location'],['decline','Decline'],['fail','Fail'],['succeed','Succeed'],['wait','Wait for storage']].map(([value,label])=>({value,label})),
        onValueChange:setResponse}),
      h(ui.Button,{onClick:()=>setDirty(false)},language === 'ko' ? '변경 표시 지우기' : 'Clear unsaved state'));
  }}`;
  let probeDocumentPath;
  let shortcutDocumentPath;
  const probeCode = () => `export default function(React){return function Screen({ui,openDocument}) {
    const h = React.createElement;
    const [value,setValue] = React.useState('Ready');
    const [voltage,setVoltage] = React.useState(true);
    const [current,setCurrent] = React.useState(false);
    const [query,setQuery] = React.useState('측정 그룹');
    const [error,setError] = React.useState('');
    const errorId = React.useId();
    const dialogErrorId = React.useId();
    const netErrorId = React.useId();
    const [dialog,setDialog] = React.useState(false);
    const [popover,setPopover] = React.useState(false);
    const [compactOpen,setCompactOpen] = React.useState(false);
    const [showMore,setShowMore] = React.useState(false);
    const [focusOpen,setFocusOpen] = React.useState(false);
    const [focusAnchor,setFocusAnchor] = React.useState(null);
    const [dismissals,setDismissals] = React.useState([]);
    const [anchor,setAnchor] = React.useState(null);
    return h(ui.ScreenLayout, {width:'narrow'},
      h(ui.ContextMenu,{trigger:h(ui.Button,null,'Menu target'),actions:[
        {id:'blocked',label:'Unavailable action',icon:null,group:'preview',disabled:true,disabledReason:'Not available yet',run:()=>setValue('Unexpected')},
        {id:'run',label:'Run action',icon:null,group:'execute',run:()=>setValue('Done')},
        {id:'empty',label:'No choices',icon:null,children:[{id:'hidden',label:'Hidden',visible:false,icon:null,run:()=>{}}]},
        {id:'record',label:'Record',icon:null,group:'execute',run:()=>setValue('Unexpected'),children:[
          {id:'voltage',label:'Voltage',icon:null,checked:voltage,run:()=>setVoltage(!voltage)},
          {id:'current',label:'Current',icon:null,checked:current,run:()=>setCurrent(!current)},
          {id:'add',label:'Add to graph',icon:null,children:[
            {id:'graph',label:'Graph 1',icon:null,run:()=>setValue('Graph 1')},
          ]},
        ]},
      ]}),
      h('output',null,value),
      h('form',{onSubmit:event=>{event.preventDefault();if (!query.trim()) setError('측정 그룹 이름을 입력한 뒤 다시 확인하세요.');}},
        h(ui.Toolbar,null,
          h('label',null,'측정 그룹 이름',h(ui.Input,{value:query,
            onChange:event=>{setQuery(event.target.value);setError('');},
            'aria-invalid':error ? true : undefined, 'aria-describedby':error ? errorId : undefined})),
          h(ui.Button,{type:'submit'},'확인')),
        h(ui.FieldError,{id:errorId},error)),
      h('section',{'aria-label':'측정 미리보기',style:{height:160,paddingBlockStart:32}},
        error ? h(ui.InPlaceStatus,{tone:'error'},'측정 그룹의 미리보기를 열 수 없습니다.')
          : h(ui.SummaryCard,{label:'측정 건수',value:3})),
      h('p',null,'측정값은 그룹별로 표시됩니다.'),
      h(ui.Button,{onClick:()=>setDialog(true)},'Edit measurement'),
      h(ui.Dialog,{open:dialog,onOpenChange:setDialog,title:'Edit measurement',size:'wide',
        actions:h(React.Fragment,null,
          h(ui.Button,{onClick:()=>setDialog(false)},'Cancel'),
          h(ui.Button,{onClick:()=>openDocument({path:${JSON.stringify(shortcutDocumentPath)}})},'Open reference document'))},
        h('label',null,'Measurement name',h(ui.Input,{defaultValue:'Sample'})),
        h('label',null,'Measurement limit',h(ui.Input,{'aria-invalid':true,'aria-describedby':dialogErrorId,defaultValue:'-1'})),
        h(ui.FieldError,{id:dialogErrorId},'Enter a positive limit.')),
      h(ui.Button,{'aria-expanded':popover,onClick:()=>setPopover(true)},'Edit net label'),
      h('svg',{width:100,height:32,role:'img','aria-label':'Schematic'},
        h('text',{ref:setAnchor,x:8,y:22,fill:'currentColor'},'NET 1')),
      h(ui.Popover,{anchor,open:popover,onOpenChange:(open,reason)=>{setValue(reason);setPopover(open);},label:'Net label'},
        h('label',null,'Name',h(ui.Input,{defaultValue:'NET 1','aria-invalid':true,'aria-describedby':netErrorId})),
        h(ui.FieldError,{id:netErrorId,side:'top'},'Choose a unique net name.'),
        h(ui.Button,{onClick:()=>openDocument({path:${JSON.stringify(probeDocumentPath)}})},'Open reference document')),
      h(ui.Button,{onClick:()=>setCompactOpen(true)},'Edit compact properties'),
      h(ui.Popover,{anchor,open:compactOpen,compact:true,side:'right',align:'start',label:'Compact properties',
        onOpenChange:(open,reason)=>{setValue(reason);if(reason==='escape')setCompactOpen(open);}},
        h('label',null,'Value',h(ui.Input,{compact:true,defaultValue:'10'})),
        h(ui.Select,{compact:true,hideLabel:true,label:'Unit',value:'V',options:[{value:'V',label:'V'}],onValueChange:()=>{}}),
        h(ui.Button,{size:'sm',onClick:()=>setShowMore(true)},'Show details'),
        showMore && h('p',null,'Additional settings')),
      h(ui.Button,{ref:setFocusAnchor,onClick:()=>setFocusOpen(true)},'Edit short value'),
      h(ui.Button,null,'Outside control'),
      h('div',{role:'status','aria-label':'Dismissal requests'},dismissals.join(', ') || 'None'),
      h(ui.Popover,{anchor:focusAnchor,open:focusOpen,compact:true,side:'right',align:'start',label:'Short value',
        onOpenChange:(open,reason)=>{if(!open)setDismissals(previous=>[...previous,reason]);if(reason==='escape')setFocusOpen(open);}},
        h('label',null,'Amount',h(ui.Input,{compact:true,defaultValue:'10'}))));
  }}`;
  const code = () => probeMode ? probeCode() : sharedMode ? sharedCode() : frameMode ? frameCode() : emptyMode ? `export default function(React){return function Screen({ui}){return React.createElement(ui.ScreenLayout,null,React.createElement('section',null,React.createElement('h3',null,'Selected measurement'),React.createElement('p',null,'Details of the selected measurement.')),React.createElement(ui.DataTable,{title:'Empty measurements',columns:['Value'],rows:[]}));}}` : documentMode ? `export default function(React){return function Screen({ui}) { const [fillHeight,setFillHeight]=React.useState(false); const [scale,setScale]=React.useState(1),[key,setKey]=React.useState(0),[target,setTarget]=React.useState({revision:${JSON.stringify(documentRevision)},path:${JSON.stringify(complexPath)}}),[state,setState]=React.useState(),[shown,setShown]=React.useState(true),[narrow,setNarrow]=React.useState(false),[,setSeen]=React.useState(),[requestedPath,setPath]=React.useState(${JSON.stringify(documentPath)});return React.createElement(ui.ScreenLayout,{description:"Synthetic document comparison",fillHeight,actions:React.createElement(ui.Button,{onClick:()=>setFillHeight(value=>!value)},"Toggle fill height")},React.createElement(ui.Toolbar,null,React.createElement(ui.Button,{onClick:()=>setScale(value=>value===1?0.5:1)},"Toggle preview scale"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:${JSON.stringify(documentRevision)},path:${JSON.stringify(tableCell)}})},"Go to table cell"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(lastPath)}})},"Go to last block"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(complexPath)}})},"Go to complex equation"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(complexPath)},top:120})},"Place complex equation at 120"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(complexPath)},top:240})},"Place complex equation at 240"),React.createElement(ui.Button,{onClick:()=>setTarget(value=>({...value,highlight:false}))},"Hide target highlight"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(definitionPath)}})},"Go to endnote definition"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(callPath)}})},"Go to endnote call"),React.createElement(ui.Button,{onClick:()=>setNarrow(value=>!value)},"Toggle narrow preview"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(callPath)},highlight:false})},"Follow call without highlight"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:[9999]})},"Unknown target"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:"old",path:${JSON.stringify(tableCell)}})},"Use stale target"),React.createElement(ui.Button,{onClick:()=>setKey(k=>k+1)},"Read again"),React.createElement(ui.Button,{onClick:()=>setShown(s=>!s)},"Toggle preview"),React.createElement(ui.Button,{onClick:()=>setPath(${JSON.stringify(documentPath)}+".missing.md")},"Missing document"),React.createElement(ui.Button,{onClick:()=>setPath("/outside/not-open.md")},"Outside folder"),React.createElement(ui.Button,{onClick:()=>setPath(${JSON.stringify(documentPath)})},"Original document"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(firstPath)}})},"Go to first block"),React.createElement(ui.Button,{onClick:()=>setTarget({revision:state?.revision,path:${JSON.stringify(firstCell)}})},"Go to first cell"),React.createElement("output",null,({loading:"Loading",ready:"Ready",error:"Failed","stale-target":"Saved document changed","target-not-found":"Target not found"})[state?.state]??"Ready")),React.createElement("div",{style:{display:"flex",flexWrap:fillHeight?"nowrap":"wrap",flex:fillHeight?1:undefined,minHeight:0,gap:"var(--space-4)"}},React.createElement("section",{style:{flex:"1 1 320px",minWidth:0,overflow:"auto"}},React.createElement("h2",null,"Source material"),React.createElement("p",null,"Synthetic source for comparison. Source display is owned by the plugin.")),shown&&React.createElement("div",{style:{flex:narrow?"0 1 260px":"1 1 320px",minWidth:0}},React.createElement(ui.DocumentView,{path:requestedPath,scale,reloadKey:key,target:target&&{...target},onStateChange:setState,height:fillHeight?"fill":480,onVisibleBlockLayoutChange:value=>(globalThis.__viewLayouts??=[]).push(value),onVisibleBlockChange:value=>{setSeen(value.path);(globalThis.__viewScroll??=[]).push({...value,time:performance.now()});},onBlockClick:value=>(globalThis.__viewClicks??=[]).push(value)}))));}}` : !interactions ? baselineCode() : `export default function(React){return function Screen({ui,pickPath,openDocument,saveDocument}) {
    const [path,setPath]=React.useState(${JSON.stringify(actionPath)}),[result,setResult]=React.useState('Ready');
    const firstSave=React.useRef(saveDocument);const run=promise=>promise.then(value=>setResult(JSON.stringify(value))).catch(error=>setResult(error.name+': '+error.message));
    return React.createElement(ui.ScreenLayout,{description:'Select a source or destination on this Host.'},
      React.createElement(ui.Input,{'aria-label':'Action path',value:path,onChange:e=>setPath(e.target.value)}),
      React.createElement(ui.Toolbar,null,...['pdf','folder','document','file'].map(kind=>React.createElement(ui.Button,{key:kind,onClick:()=>run(pickPath({kind}))},'Pick '+kind)),
        React.createElement(ui.Button,{onClick:()=>run(pickPath({kind:'folder',scope:'host'}))},'Host folder'),
        React.createElement(ui.Button,{onClick:()=>run(pickPath({kind:'document',scope:'host',initialPath:path}))},'Host document'),
        React.createElement(ui.Button,{onClick:()=>run(pickPath({kind:'file',scope:'host',initialPath:path,extensions:['.csv']}))},'Host CSV'),
        React.createElement(ui.Button,{onClick:()=>run(pickPath({kind:'folder',scope:'unknown'}))},'Invalid scope'),
        React.createElement(ui.Button,{onClick:()=>run(pickPath({kind:'newFile',scope:'host',extension:'.csv'}))},'Host new file'),
        React.createElement(ui.Button,{onClick:()=>run(pickPath({kind:'folder',initialPath:path}))},'Pick initial'),
        React.createElement(ui.Button,{onClick:()=>run(pickPath({kind:'file',extensions:['.csv']}))},'Pick filtered'),
        React.createElement(ui.Button,{onClick:()=>run(pickPath({kind:'file',scope:'opened',initialPath:path}))},'Pick file initial'),
        React.createElement(ui.Button,{onClick:()=>run(openDocument({path}))},'Open existing'),
        React.createElement(ui.Button,{onClick:()=>run(firstSave.current({name:'screen-child.md',folder:path || undefined,authoring:{title:'Child result',inputs:[{key:'child',blocks:[{kind:'paragraph',text:'Created in a selected subfolder.'}]}]},open:true}))},'Save child')),
      React.createElement('details',null,React.createElement('summary',null,'Details'),React.createElement('output',null,result)));}}`;
  const screenCatalogRoute = route => watchFiles ? route.fallback() : route.fulfill({json:{screens:enabled ? [{
    plugin:'fixture.code',id:'main',entry:'screen.jsx',title:'Measurements',icon:'ChartColumn',primary:true,
    code:unsavedMode ? unsavedCode : code(),codeRevision:String(revision),
    ...(unsavedMode ? {fileActions:[{id:'review',label:'Review measurement',screenId:'main',extensions:['.csv'],openByDefault:true}]} : {}),
  }] : [],receipt:{outcome:'success'}}});
  await page.route('**/api/plugin-screens', screenCatalogRoute);
  await page.route('**/api/plugins', route => {
    if(route.request().method()!=='POST')return route.continue();
    const body=route.request().postDataJSON(); expect(body.action).toBe('screen-invoke');expect(body.plugin).toBe('fixture.code');expect(body.operation).toBe('fixture.code.measurements');calls++;
    if(operationFailure)return route.fulfill({json:{error:'Use a group ID. <b>Plain text</b>',code:'invalid_group',message:'Use a group ID. <b>Plain text</b>',errorKind:'failed',receipt:{outcome:'failure'}}});
    return route.fulfill({json:{result:{points:[10,18,24]},receipt:{outcome:'success'}}});
  });
  const probeOrigin = page.url().split('/').slice(0,3).join('/');
  const initial=await (await page.request.get(probeOrigin+'/api/document',{headers:{Connection:'close'}})).json();const root=initial.allowedRoots[0];
  probeDocumentPath = [root,'fixture','a.md'].join(root.includes('\\')?'\\':'/');
  shortcutDocumentPath = [root,'fixture','figure-reference.md'].join(root.includes('\\')?'\\':'/');
  await page.reload();await page.setViewportSize({width:1440,height:1000});
  {
    const openMeasurements = page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true});
    const closeMeasurements = page.getByRole('button',{name:'Close Measurements',exact:true});
    const measurementName = page.getByRole('textbox',{name:'Measurement name'});
    const dirtyScreen = page.getByRole('tab',{name:'Measurements, Unsaved changes',exact:true});
    const closeConfirmation = page.getByRole('dialog');
    const discardScreen = page.getByRole('dialog',{name:'Discard changes to “Measurements”?',exact:true}).getByRole('button',{name:'Discard and close',exact:true});
    const chooseSaveResponse = (response, windowPage = page) =>
      windowPage.getByRole('combobox',{name:'Save response'}).selectOption({label:response});
    const saveConfirmation = page.getByRole('dialog',{name:'Save changes to “Measurements”?',exact:true});
    const saveScreen = saveConfirmation.getByRole('button',{name:'Save',exact:true});
    const dontSaveScreen = saveConfirmation.getByRole('button',{name:"Don't save",exact:true});
    const unloadProtected = () => page.evaluate(() => {
      const event = new Event('beforeunload',{cancelable:true});
      window.dispatchEvent(event);
      return event.defaultPrevented;
    });
    const preference = (key,value) => page.evaluate(({key,value}) => {
      localStorage.setItem(key,value);
      window.dispatchEvent(new StorageEvent('storage',{key,storageArea:localStorage}));
    }, {key:`${brand.storagePrefix}.${key}`,value});
    const captureReview = async (action, protectedAction, ready) => {
      await preference('uiLanguage','ko');
      for (const theme of ['light','dark']) {
        await preference('theme',theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
        await ready();
        const phase = protectedAction ? 'after' : 'before';
        await page.screenshot({path:`tmp/screen-unsaved-${action}-${phase}-1440-ko-${theme}.png`,
          animations:'disabled',mask:[page.locator('.activity-bar-status')]});
      }
      await preference('theme','light');
      await preference('uiLanguage','en');
    };
    if (screenshots) {
      await preference('uiLanguage','ko');
      await openMeasurements.click();
      const field = page.getByRole('textbox',{name:'측정 이름'});
      await field.fill('전압 스윕');
      const supported = await field.getAttribute('data-reports-unsaved') === 'true';
      for (const theme of ['light','dark']) {
        await preference('theme',theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
        const capture = async state => {
          await page.mouse.move(1050,350);
          await page.screenshot({path:`tmp/screen-unsaved-${state}-1440-ko-${theme}.png`,animations:'disabled',mask:[page.locator('.activity-bar-status')]});
        };
        await capture(supported ? 'tab' : 'before');
        if (supported) {
          await expect(page.getByRole('tab',{name:'Measurements, 저장하지 않은 변경 사항',exact:true})).toBeVisible();
          await page.getByRole('button',{name:'Measurements 닫기',exact:true}).click();
          await expect(closeConfirmation.getByRole('button',{name:'버리고 닫기',exact:true})).toBeVisible();
          await capture('after');
          await closeConfirmation.getByRole('button',{name:'취소',exact:true}).click();
          await expect(closeConfirmation).toHaveCount(0);
        }
      }
      await preference('theme','light');
      await preference('uiLanguage','en');
      if (supported) await page.getByRole('button',{name:'Clear unsaved state',exact:true}).click();
      await closeMeasurements.click();
    }
    await openMeasurements.click();
    await measurementName.fill('Voltage sweep');
    await chooseSaveResponse('Succeed');
    await chooseSaveResponse('No save');
    const screenTab = await dirtyScreen.boundingBox();
    await closeMeasurements.click();
    await expect(discardScreen).toBeVisible();
    await expect.poll(async()=>Math.abs((await closeConfirmation.boundingBox()).x-screenTab.x)).toBeLessThan(1);
    expect((await closeConfirmation.boundingBox()).y).toBeGreaterThan(screenTab.y+screenTab.height);
    await expect(closeConfirmation.getByRole('button')).toHaveCount(2);
    await closeConfirmation.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(closeMeasurements).toBeFocused();
    await expect(dirtyScreen).toHaveAttribute('aria-selected','true');
    await expect(measurementName).toHaveValue('Voltage sweep');
    await chooseSaveResponse('Succeed');
    expect(await unloadProtected()).toBe(true);
    const moveAction = (windowPage, name) => windowPage.getByRole('menuitem',{name,exact:true});
    const clearEdits = windowPage => windowPage.getByRole('button',{name:'Clear unsaved state',exact:true});
    const guardMove = async (windowPage, actionName) => {
      await windowPage.getByRole('tab',{name:'Measurements, Unsaved changes',exact:true}).click({button:'right'});
      const action = moveAction(windowPage, actionName);
      await expect(action).toBeVisible();
      await expect.soft(action).toHaveAttribute('aria-disabled','true',{timeout:1200});
      await action.hover();
      await expect.soft(windowPage.getByText('Save or discard changes before moving.',{exact:true})).toBeVisible({timeout:1500});
      if (screenshots && windowPage === page) {
        const blocked = await action.getAttribute('aria-disabled') === 'true';
        await captureReview('move', blocked, async () => {
          await moveAction(page,'새 창으로 옮기기').hover();
          if (blocked) await expect(page.getByText('변경을 저장하거나 버린 뒤 옮길 수 있습니다',{exact:true})).toBeVisible();
        });
      }
      await windowPage.keyboard.press('Escape');
      await windowPage.keyboard.press('Escape');
      await expect(action).toHaveCount(0);
    };
    await guardMove(page, 'Move to new window');
    // A real drag cannot leave the page; the shell judges the dragend point outside the window frame.
    const dragOutOfWindow = name => page.getByRole('tab',{name,exact:true}).evaluate(tab => {
      const dataTransfer = new DataTransfer();
      tab.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer}));
      tab.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer,screenX:window.screenX + window.outerWidth + 40,screenY:window.screenY + 40}));
    });
    await dragOutOfWindow('Measurements, Unsaved changes');
    // This scenario hides floating notifications; the refusal is still registered in the center.
    await expect(page.locator('.notification-center')).toContainText('Save or discard changes before moving.');
    await expect(dirtyScreen).toHaveAttribute('aria-selected','true');
    await closeMeasurements.click();
    await dontSaveScreen.click();
    await expect(closeMeasurements).toHaveCount(0);
    expect(await unloadProtected()).toBe(false);

    await openMeasurements.click();
    await measurementName.fill('Saved sweep');
    await clearEdits(page).click();
    await expect(dirtyScreen).toHaveCount(0);
    // The child reads the same synthetic screen catalog through the browser context.
    await page.context().route('**/api/plugin-screens', screenCatalogRoute);
    try {
      const popup = page.waitForEvent('popup');
      await dragOutOfWindow('Measurements');
      const child = await popup;
      const childField = child.getByRole('textbox',{name:'Measurement name'});
      await childField.fill('Detached sweep');
      await chooseSaveResponse('Choose location',child);
      await child.getByRole('button',{name:'Close Measurements',exact:true}).click();
      await child.getByRole('dialog').getByRole('button',{name:'Save',exact:true}).click();
      const childForm = child.getByRole('dialog',{name:'Save measurement',exact:true});
      await childForm.getByRole('button',{name:'Edit path',exact:true}).click();
      await childForm.getByTestId('folder-path').fill(probeDocumentPath.slice(0,-'a.md'.length));
      await childForm.getByTestId('folder-path').press('Enter');
      await expect(childForm.getByTestId('new-file-directory')).toHaveAttribute('title', probeDocumentPath.slice(0,-'/a.md'.length));
      await expect(page.getByTestId('folder')).toHaveCount(0);
      await childForm.getByRole('button',{name:'Cancel',exact:true}).click();
      await expect(childForm).toHaveCount(0);
      await chooseSaveResponse('Succeed',child);
      await guardMove(child, 'Return to main window');
      await expect(childField).toHaveValue('Detached sweep');
      await clearEdits(child).click();
      await child.getByRole('tab',{name:'Measurements',exact:true}).click({button:'right'});
      await clickAndWaitForPageClose(moveAction(child,'Return to main window'));
      await expect(measurementName).toBeVisible();
    } finally {
      await page.context().unroute('**/api/plugin-screens', screenCatalogRoute);
    }
    await closeMeasurements.click();
    await expect(closeMeasurements).toHaveCount(0);
    await expect(closeConfirmation).toHaveCount(0);

    const saveError = page.locator('.notification-center').getByText('Measurement could not be saved.',{exact:true});
    await openMeasurements.click();
    await measurementName.fill('Keep on cancel');
    await chooseSaveResponse('Choose location');
    await closeMeasurements.click();
    await expect(saveScreen).toBeVisible();
    if (screenshots) {
      await preference('uiLanguage','ko');
      await expect(page.getByRole('dialog',{name:'“Measurements”의 변경 사항을 저장할까요?',exact:true})).toBeVisible();
      await page.screenshot({path:'tmp/2388-screen-save-dialog-1440-ko-light.png',animations:'disabled',mask:[page.locator('.activity-bar-status')]});
      await preference('uiLanguage','en');
    }
    await saveScreen.click();
    const saveLocation = page.getByRole('dialog',{name:'Save measurement',exact:true});
    await expect(saveLocation).toBeVisible();
    await saveLocation.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(saveConfirmation).toHaveCount(0);
    await expect(closeMeasurements).toBeFocused();
    await expect(dirtyScreen).toHaveAttribute('aria-selected','true');
    await expect(measurementName).toHaveValue('Keep on cancel');
    await expect(saveError).toHaveCount(0);
    await chooseSaveResponse('Fail');
    await closeMeasurements.click();
    await saveScreen.click();
    await expect(saveConfirmation).toHaveCount(0);
    await expect(closeMeasurements).toBeFocused();
    await expect(saveError).toHaveCount(1);
    await expect(measurementName).toHaveValue('Keep on cancel');
    await chooseSaveResponse('Succeed');
    await closeMeasurements.click();
    await saveScreen.click();
    await expect(closeMeasurements).toHaveCount(0);

    await openMeasurements.click();
    await measurementName.fill('Previous revision');
    await expect(dirtyScreen).toBeVisible();
    await closeMeasurements.click();
    await expect(discardScreen).toBeVisible();
    revision++;
    await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
    await expect(closeConfirmation).toHaveCount(0);
    await expect(measurementName).toHaveValue('');
    await expect(dirtyScreen).toHaveCount(0);

    let finishStorage;
    const storageGate = new Promise(resolve => { finishStorage = resolve; });
    const holdStorage = async route => {
      if (route.request().postDataJSON()?.action !== 'screen-storage') return route.fallback();
      await storageGate;
      await route.fulfill({json:{receipt:{outcome:'success'}}});
    };
    await page.route('**/api/plugins',holdStorage);
    try {
      await measurementName.fill('Saving previous revision');
      await chooseSaveResponse('Wait for storage');
      await measurementName.fill('Latest draft');
      await closeMeasurements.click();
      const saving = page.waitForRequest(request => request.url().endsWith('/api/plugins') &&
        request.method() === 'POST' && request.postDataJSON()?.action === 'screen-storage');
      await saveScreen.click();
      const storage = await saving;
      expect(storage.postDataJSON().value).toBe('Latest draft');
      await expect(saveScreen).toBeDisabled();
      await expect(dontSaveScreen).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(saveConfirmation).toBeVisible();
      revision++;
      await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
      await expect(closeConfirmation).toHaveCount(0);
      await expect(measurementName).toHaveValue('');
      await measurementName.fill('Replacement revision');
      finishStorage();
      expect((await storage.response()).ok()).toBe(true);
      await expect(dirtyScreen).toHaveAttribute('aria-selected','true');
      await expect(measurementName).toHaveValue('Replacement revision');
    } finally {
      finishStorage();
      await page.unroute('**/api/plugins',holdStorage);
    }

    await measurementName.fill('Review together');
    await chooseSaveResponse('Decline');
    await openPath(page,probeDocumentPath);
    await page.locator('.tiptap:visible').click();
    await page.keyboard.insertText(' mixed close draft');
    await openPath(page,shortcutDocumentPath);
    await page.getByRole('tab',{name:'figure-reference.md',exact:true}).click({button:'right'});
    await page.getByRole('menuitem',{name:'Close Others',exact:true}).click();
    await expect(saveConfirmation).toContainText('Measurements');
    const centered = () => expect.poll(() => closeConfirmation.evaluate(node => {
      const r = node.getBoundingClientRect();
      return Math.max(Math.abs(r.x+r.width/2-innerWidth/2),Math.abs(r.y+r.height/2-innerHeight/2));
    })).toBeLessThan(1);
    await expect(closeConfirmation).toHaveAccessibleDescription('1 more to review');
    await centered();
    await saveScreen.click();
    await expect(closeConfirmation).toHaveAccessibleName('Save changes to “a.md”?');
    await centered();
    await expect(closeConfirmation.getByRole('button',{name:'Save',exact:true})).toBeVisible();
    if (screenshots) {
      await preference('uiLanguage','ko');
      await expect(page.getByRole('dialog',{name:'“a.md”의 변경 사항을 저장할까요?',exact:true})).toBeVisible();
      await page.screenshot({path:'tmp/2388-document-save-dialog-1440-ko-light.png',animations:'disabled',mask:[page.locator('.activity-bar-status')]});
      await preference('uiLanguage','en');
    }
    await closeConfirmation.getByRole('button',{name:"Don't save",exact:true}).click();
    await expect(closeConfirmation).toHaveCount(0);
    await expect(page.getByRole('tab',{name:/^a\.md/})).toHaveCount(0);
    await expect(dirtyScreen).toHaveAttribute('aria-selected','false');
    await expect(page.getByRole('tab',{name:'figure-reference.md',exact:true})).toHaveAttribute('aria-selected','true');
    await closeMeasurements.click();
    await dontSaveScreen.click();
    await page.getByRole('button',{name:'Close figure-reference.md',exact:true}).click();

    await enableFolderTrash();
    const reviewFolder = page.getByRole('treeitem',{name:'unsaved-review',exact:true});
    await reviewFolder.press('ArrowRight');
    const reviewFile = page.getByRole('treeitem',{name:'review.csv',exact:true});
    await reviewFile.dblclick();
    await measurementName.fill('Keep the review');
    await chooseSaveResponse('Succeed');
    const dirtyReview = page.getByRole('tab',{name:'review.csv, Unsaved changes',exact:true});
    await expect(dirtyReview).toBeVisible();
    const deleteFromExplorer = async (row, action) => {
      await row.click({button:'right'});
      await page.getByRole('menuitem',{name:action,exact:true}).click();
    };
    const cancelDelete = async () => {
      await closeConfirmation.getByRole('button',{name:'Cancel',exact:true}).click();
      await expect(closeConfirmation).toHaveCount(0);
    };
    await deleteFromExplorer(reviewFile,'Delete file…');
    const discardFile = closeConfirmation.getByRole('button',{name:'Delete and discard changes',exact:true});
    await expect.soft(discardFile).toBeVisible({timeout:1200});
    await expect.soft(closeConfirmation).toContainText('Unsaved changes will be discarded.',{timeout:1200});
    if (screenshots) {
      const warned = await discardFile.isVisible();
      await captureReview('delete', warned, () => expect(closeConfirmation.getByRole('button',{
        name: warned ? '삭제하고 변경 버리기' : '휴지통으로 이동',exact:true,
      })).toBeVisible());
    }
    await cancelDelete();
    await deleteFromExplorer(reviewFolder,'Delete folder…');
    const trashFolder = closeConfirmation.getByRole('button',{name:'Move to Trash',exact:true});
    await trashFolder.click();
    await expect.soft(trashFolder).toHaveAccessibleDescription(/Save or discard changes in these tabs.*review\.csv/,{timeout:1500});
    await cancelDelete();
    await expect(dirtyReview).toBeVisible();
    await expect(measurementName).toHaveValue('Keep the review');
    await page.getByRole('button',{name:'Close review.csv',exact:true}).click();
    await page.getByRole('dialog',{name:'Save changes to “review.csv”?',exact:true})
      .getByRole('button',{name:"Don't save",exact:true}).click();
    await expect(dirtyReview).toHaveCount(0);
    await page.unroute('**/api/folder-trash');
    await page.unroute('**/api/host-capabilities');
  }
  if (!screenshots) {
    watchFiles = true;
    const checkScreen = async (capture = false, file) => {
      const result = await page.request.post(probeOrigin + '/api/plugin-screens', {
        headers: {Origin:probeOrigin}, data: {action:'check-screen',plugin:'fixture.code', file, ...(capture ? {capture} : {})},
      });
      const reply = await result.json();
      expect(reply).toMatchObject({plugin:'fixture.code',screen:'main',settled:true,
        receipt:{operation:'plugins.check-screen',version:1,outcome:'success'}});
      return reply;
    };
    expect(pluginFixture.installMeasurementScreen(revisionCode).receipt.outcome).toBe('success');
    await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
    let finishSave;
    const saveReceipt = new Promise(resolve => { finishSave = resolve; });
    let resumeObservation;
    const observation = new Promise(resolve => { resumeObservation = resolve; });
    const holdObservation = async route => { await observation; await route.fallback(); };
    let saves = 0;
    const measurementOperations = async route => {
      const body = route.request().postDataJSON();
      if (body?.action === 'screen-storage' || body?.operation === 'fixture.code.update-view') return route.continue();
      if (body?.plugin !== 'fixture.code' || !['fixture.code.read-measurement','fixture.code.save-measurement'].includes(body.operation)) return route.fallback();
      const saving = body.operation === 'fixture.code.save-measurement';
      const result = pluginFixture.measurementRevision(body.input.file, saving ? 'time,value\n00:00,' + (41 + ++saves) + '\n' : undefined);
      if (saving) await saveReceipt;
      await route.fulfill({json:{result,receipt:{outcome:'success'}}});
    };
    await page.route('**/api/plugins', measurementOperations);
    const status = windowPage => windowPage.getByLabel('Measurement revision');
    const visibleStatus = windowPage => status(windowPage).filter({visible:true});
    const row = name => page.getByRole('treeitem',{name,exact:true});
    try {
      await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
      await page.getByRole('button',{name:'Watch measurement'}).click();
      await expect(visibleStatus(page)).toHaveText('Current');
      pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,18\n');
      await expect(visibleStatus(page)).toHaveText('Changed');
      await page.getByRole('button',{name:'Close Measurements',exact:true}).click();

      await row('measurements.CSV').dblclick();
      await expect(visibleStatus(page)).toHaveText('Current');
      await row('review.csv').dblclick();
      await expect(visibleStatus(page)).toHaveText('Current');
      const reviewPath = await row('review.csv').getAttribute('data-path');
      const refuseReview = route => {
        const paths = route.request().url().match(/[?&]paths=([^&]+)/)?.[1];
        return paths && JSON.parse(decodeURIComponent(paths.replaceAll('+',' '))).includes(reviewPath)
          ? route.fulfill({status:403,json:{error:'Path is outside the allowed folders.'}})
          : route.fallback();
      };
      await page.route('**/api/folder-version?**', refuseReview);
      try {
        await page.waitForResponse(response => response.url().includes('/api/folder-version?') && response.status() === 403);
        const changed = pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,24\n');
        await expect.soft(status(page).filter({visible:false}), 'A refused screen path must leave other screens observable').toHaveAttribute('data-revision',changed);
      } finally {
        await page.unroute('**/api/folder-version?**', refuseReview);
      }
      await expect(visibleStatus(page)).toHaveText('Current');

      const beforeSave = pluginFixture.measurementRevision(reviewPath);
      await page.getByRole('button',{name:'Save measurement'}).click();
      await expect.poll(() => pluginFixture.measurementRevision(reviewPath)).not.toBe(beforeSave);
      await expect(visibleStatus(page)).toHaveAttribute('data-revision',pluginFixture.measurementRevision(reviewPath));
      await expect(visibleStatus(page)).toHaveText('Saving');
      finishSave();
      await expect(visibleStatus(page)).toHaveText('Current');

      await page.route('**/api/folder-version?**', holdObservation);
      const previous = pluginFixture.measurementRevision(reviewPath);
      await page.getByRole('button',{name:'Save measurement'}).click();
      await expect.poll(() => pluginFixture.measurementRevision(reviewPath)).not.toBe(previous);
      await expect(visibleStatus(page)).toHaveText('Current');
      await expect(visibleStatus(page)).toHaveAttribute('data-revision',previous);
      resumeObservation();
      await page.unroute('**/api/folder-version?**', holdObservation);
      await expect(visibleStatus(page)).toHaveAttribute('data-revision',pluginFixture.measurementRevision(reviewPath));
      await expect(visibleStatus(page)).toHaveText('Current');

      await page.context().route('**/api/plugin-screens', screenCatalogRoute);
      await page.context().route('**/api/plugins', measurementOperations);
      await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
      await page.getByRole('tab',{name:'Measurements',exact:true}).click({button:'right'});
      const popup = page.waitForEvent('popup');
      await page.getByRole('menuitem',{name:'Move to new window',exact:true}).click();
      const child = await popup;
      await child.getByRole('button',{name:'Watch measurement'}).click();
      await expect(visibleStatus(child)).toHaveText('Current');
      const ranges = windowPage => windowPage.getByLabel('View range', { exact: true });
      const hiddenRange = ranges(page).filter({visible:false});
      const activeRange = ranges(page).filter({visible:true});
      await expect(hiddenRange).toHaveText('Default');
      await expect(activeRange).toHaveText('Default');
      await expect(ranges(child)).toHaveText('Default');
      const folder = page.getByTestId('folder');
      const rootPath = await folder.getAttribute('data-root');
      await folder.locator('[data-folder-menu]').click();
      await page.getByRole('menuitem',{name:'Close folder',exact:true}).click();
      await expect(folder).toHaveCount(0);
      // No tree in either window. A refused path must not suppress revisions or signals.
      await page.route('**/api/folder-version?**', refuseReview);
      const outside = pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,29\n');
      await page.waitForResponse(response => response.url().includes('screenSignals=') && response.status() === 403);
      await expect(visibleStatus(child)).toHaveAttribute('data-revision',outside);
      await expect(status(page).filter({visible:false})).toHaveAttribute('data-revision',outside);
      expect(pluginFixture.updateMeasurementView(32).receipt.outcome).toBe('success');
      await expect(hiddenRange).toHaveText('32');
      await expect(activeRange).toHaveText('32');
      await expect(ranges(child)).toHaveText('32');
      await expect(hiddenRange).toHaveAttribute('data-signals','1');
      await expect(activeRange).toHaveAttribute('data-signals','1');
      await expect(ranges(child)).toHaveAttribute('data-signals','1');
      await page.unroute('**/api/folder-version?**', refuseReview);
      // Hold a real revision response until its tab is gone. The next poll must drop that path.
      const stale = Promise.withResolvers();
      const poll = /\/api\/folder-version\?.*measurements\.CSV/;
      await page.route(poll, async route => {
        pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,31\n');
        const response = await route.fetch();
        stale.resolve({route,response});
      }, {times:1});
      const {route,response} = await stale.promise;
      await page.getByRole('button',{name:'Close measurements.CSV',exact:true}).click();
      const following = page.waitForRequest(request => request.url().includes('screenSignals='));
      await route.fulfill({response});
      expect((await following).url()).not.toContain('measurements.CSV');
      await expect(status(page)).toHaveCount(1);
      const next = pluginFixture.measurementRevision(pluginFixture.measurementPath,'time,value\n00:00,32\n');
      await expect(visibleStatus(child)).toHaveAttribute('data-revision',next);
      await expect(visibleStatus(child)).toHaveText('Changed');
      await openFolderPicker(page);
      await page.getByTestId('folder-path').fill(rootPath);
      await page.getByTestId('folder-open').click();
      await row('measurements.CSV').click({button:'right'});
      await page.getByRole('menuitem',{name:'Rename…',exact:true}).click();
      const name = page.getByTestId('sidebar').getByRole('textbox',{name:'File name',exact:true});
      await name.fill('review-renamed');
      await name.press('Enter');
      await expect(name).toHaveAccessibleDescription('Return the document to the main window before moving or deleting it.');
      await name.press('Escape');
      await child.getByRole('tab',{name:'Measurements',exact:true}).click({button:'right'});
      await clickAndWaitForPageClose(child.getByRole('menuitem',{name:'Return to main window',exact:true}));
      await expect(activeRange).toHaveText('32');
      await page.waitForResponse(response => response.url().includes('screenSignals=') && response.ok());
      await expect(activeRange).toHaveAttribute('data-signals','0');
      await page.getByRole('button',{name:'Close Measurements',exact:true}).click();
      await page.getByRole('button',{name:'Close review.csv',exact:true}).click();

      await openPath(page,probeDocumentPath);
      const editor = page.locator('.tiptap:visible');
      await editor.click();
      await page.keyboard.insertText(' check focus');
      const first = await checkScreen();
      expect(first.errors).toEqual([]);
      await expect(editor).toBeFocused();
      await page.keyboard.press('Control+z');
      // Observe the actual uncaught event, suppressing only this fixture's default browser report.
      await page.evaluate(() => window.addEventListener('error', function expected(event) {
        if (event.error?.message !== 'Fixture button failure') return;
        event.preventDefault();
        window.removeEventListener('error', expected);
      }));
      await page.getByRole('button',{name:'Trigger measurement errors'}).click();
      const again = await checkScreen();
      expect(again.revision).toBe(first.revision);
      expect(again.errors).toEqual(expect.arrayContaining([
        {kind:'uncaught',message:'Fixture button failure'},
        {kind:'invoke',operation:'update-view',message:expect.stringMatching(/^Invalid operation input/)},
      ]));
      expect(JSON.stringify(again)).not.toContain('not in report');
      expect(pluginFixture.installMeasurementScreen(`export default function Screen({React,fileOpen}) {
        if (fileOpen) return React.createElement('output',{'aria-label':'Checked file'},fileOpen.path);
        throw new Error('Fixture screen failure after install');
      }`).receipt.outcome).toBe('success');
      const changed = await checkScreen(true);
      expect(changed.capture.unavailable).toBe('not_desktop');
      expect(changed.revision).not.toBe(first.revision);
      expect(changed.errors).toEqual([{kind:'render',message:'Fixture screen failure after install'}]);
      await page.getByRole('button',{name:'Close Measurements',exact:true}).click();
      await page.getByRole('button',{name:'Close a.md',exact:true}).click();
      await page.locator('.sidebar').getByRole('button',{name:'More actions',exact:true}).first().click();
      await page.getByRole('menuitem',{name:'Close folder',exact:true}).click();
      await expect(page.locator('.sidebar-folder-header')).toHaveCount(0);
      const targeted = await checkScreen(false, pluginFixture.measurementPath);
      expect(targeted.errors).toEqual([]);
      expect(targeted.capture).toBeUndefined();
      const checkedFile = page.getByLabel('Checked file',{exact:true});
      await expect(checkedFile).toBeVisible();
      await expect(checkedFile).toHaveText(pluginFixture.measurementPath);
      await page.getByRole('button',{name:'Close measurements.CSV',exact:true}).click();
    } finally {
      finishSave();
      resumeObservation();
      await page.unroute('**/api/folder-version?**', holdObservation);
      await page.unroute('**/api/plugins', measurementOperations);
      await page.context().unroute('**/api/plugins', measurementOperations);
      await page.context().unroute('**/api/plugin-screens', screenCatalogRoute);
      pluginFixture.cli(['plugins','unregister','fixture.code']);
      watchFiles = false;
    }
  }
  unsavedMode = false;
  revision++;
  await page.evaluate(() => window.dispatchEvent(new Event('plugins-changed')));
  await openPath(page,probeDocumentPath);
  await page.locator('.tiptap:visible').click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText(' unsaved-screen-fixture');
  const barEntry=page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true});
  await expect(barEntry).not.toHaveAttribute('aria-current','page');
  await barEntry.click();
  const workspace=page.getByTestId('view-workspace').filter({visible:true});
  // The Activity bar marks the entry of the focused group's active screen tab.
  await expect(barEntry).toHaveAttribute('aria-current','page');
  const target = workspace.getByRole('button',{name:'Menu target',exact:true});
  await page.keyboard.press('F11');
  await expect(page.locator('.command-center-trigger')).toBeHidden();
  await target.click({button:'right'});
  await expect(page.getByRole('menuitem',{name:'Run action'})).toBeVisible();
  const menu = page.getByRole('menu');
  const separator = menu.getByRole('separator');
  await expect(separator).toBeVisible();
  const itemY = async name => (await menu.getByRole('menuitem',{name,exact:true}).boundingBox()).y;
  const separatorY = (await separator.boundingBox()).y;
  expect(separatorY).toBeGreaterThan(await itemY('Unavailable action'));
  expect(separatorY).toBeLessThan(await itemY('Run action'));
  if (screenshots) {
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await page.screenshot({path:'tmp/plugin-context-menu-1440-light.png',animations:'disabled'});
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await page.screenshot({path:'tmp/plugin-context-menu-1440-dark.png',animations:'disabled'});
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  }
  const bounds = await menu.boundingBox();
  expect(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 1440 && bounds.y + bounds.height <= 1000).toBe(true);
  await page.getByRole('menuitem',{name:'Unavailable action'}).click({force:true});
  await expect(workspace.locator('output')).toHaveText('Ready');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('.command-center-trigger')).toBeHidden();
  await expect(target).toBeFocused();
  await page.keyboard.press('F11');
  await expect(barEntry).toBeVisible();
  await target.press('ContextMenu');
  await expect(page.getByRole('menuitem',{name:'Run action'})).toBeVisible();
  const outside = await workspace.locator('output').boundingBox();
  await page.mouse.click(outside.x + outside.width / 2, outside.y + outside.height / 2);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await target.focus();
  await target.press('Shift+F10');
  await expect(page.getByRole('menuitem',{name:'Run action'})).toBeVisible();
  await page.getByRole('menuitem',{name:'Run action'}).press('Enter');
  await expect(workspace.locator('output')).toHaveText('Done');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(target).toBeFocused();
  await target.click({button:'right'});
  await page.getByRole('menuitem',{name:'Run action'}).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(target).toBeFocused();
  const record = page.getByRole('menuitem',{name:'Record',exact:true});
  const add = page.getByRole('menuitem',{name:'Add to graph'});
  const graph = page.getByRole('menuitem',{name:'Graph 1'});
  const voltage = page.getByRole('menuitemcheckbox',{name:'Voltage'});
  const current = page.getByRole('menuitemcheckbox',{name:'Current'});
  await target.click({button:'right'});
  await expect(record).toHaveAttribute('aria-haspopup','menu');
  await expect(page.getByRole('menuitem',{name:'No choices'})).toHaveCount(0);
  await record.hover();
  await expect(record).toHaveAttribute('aria-expanded','true');
  await expect(voltage).toHaveAttribute('aria-checked','true');
  await voltage.click();
  await expect(voltage).toHaveAttribute('aria-checked','false');
  await current.click();
  await expect(current).toHaveAttribute('aria-checked','true');
  await expect(workspace.locator('output')).toHaveText('Done');
  await add.hover();
  await graph.click();
  await expect(menu).toHaveCount(0);
  await expect(target).toBeFocused();
  await expect(workspace.locator('output')).toHaveText('Graph 1');
  await target.press('Shift+F10');
  await record.press('ArrowRight');
  await voltage.press('Space');
  await expect(voltage).toHaveAttribute('aria-checked','true');
  await add.press('Enter');
  await expect(graph).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(graph).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveCount(0);
  await expect(target).toBeFocused();
  const groupName = workspace.getByRole('textbox',{name:'측정 그룹 이름'});
  const previewSlot = workspace.getByRole('region',{name:'측정 미리보기'});
  const groupError = page.getByRole('alert').filter({hasText:'측정 그룹 이름을 입력한 뒤 다시 확인하세요.'});
  await expect(previewSlot.getByText('측정 건수')).toBeVisible();
  await groupName.fill('');
  const below = workspace.getByText('측정값은 그룹별로 표시됩니다.');
  const before = screenshots ? await below.boundingBox() : null;
  let feedbackGeometry;
  await groupName.press('Enter');
  await expect(groupName).toHaveAttribute('aria-invalid','true');
  await expect(groupName).toHaveAccessibleDescription('측정 그룹 이름을 입력한 뒤 다시 확인하세요.');
  await expect(groupError).toBeVisible();
  await expect(groupName).toBeFocused();
  await expect(previewSlot.getByRole('alert')).toHaveText('측정 그룹의 미리보기를 열 수 없습니다.');
  await expect(previewSlot.getByText('측정 건수')).toHaveCount(0);
  if (screenshots) {
    feedbackGeometry = {
      belowBefore: before,
      belowAfter: await below.boundingBox(),
      popup: await groupError.boundingBox(),
      input: await groupName.boundingBox(),
    };
    await page.getByRole('button',{name:'Settings',exact:true}).click();
    await page.getByTestId('ui-language').selectOption('ko');
    await page.keyboard.press('Escape');
    await groupName.click();
    const sidebar = page.locator('.sidebar');
    for (const [width,theme] of [[1440,'light'],[1440,'dark'],[640,'dark']]) {
      await page.setViewportSize({width,height:1000});
      await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
      await page.screenshot({path:`tmp/sdk-feedback-${width}-${theme}.png`,
        mask:[sidebar],maskColor:await sidebar.evaluate(node=>getComputedStyle(node).backgroundColor)});
    }
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>{document.documentElement.dataset.theme='light';});
    await page.getByRole('button',{name:'설정',exact:true}).click();
    await page.getByTestId('ui-language').selectOption('en');
    await page.keyboard.press('Escape');
  }
  await page.getByRole('tab',{name:/a\.md/}).click();
  await expect(groupError).toHaveCount(0);
  await barEntry.click();
  await expect(groupName).toHaveAccessibleDescription('측정 그룹 이름을 입력한 뒤 다시 확인하세요.');
  await groupName.fill('새 그룹');
  await expect(groupError).toHaveCount(0);
  await expect(groupName).not.toHaveAttribute('aria-invalid','true');
  await expect(groupName).toHaveAccessibleDescription('');
  await expect(previewSlot.getByText('측정 건수')).toBeVisible();
  const editMeasurement = workspace.getByRole('button',{name:'Edit measurement'});
  const measurementDialog = page.getByRole('dialog',{name:'Edit measurement'});
  const measurementName = measurementDialog.getByRole('textbox',{name:'Measurement name'});
  const measurementLimit = measurementDialog.getByRole('textbox',{name:'Measurement limit'});
  const documentTab = page.getByRole('tab',{name:/a\.md/});
  await editMeasurement.click();
  await expect(measurementName).toBeFocused();
  await expect(measurementDialog.getByRole('alert')).toBeVisible();
  await expect(measurementLimit).toHaveAccessibleDescription('Enter a positive limit.');
  await page.keyboard.press('Tab');
  await expect(measurementLimit).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(measurementDialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
  await measurementLimit.fill('12345');
  await measurementDialog.getByRole('button',{name:'Open reference document'}).click();
  const shortcutDocumentTab = page.getByRole('tab',{name:/figure-reference\.md/});
  await expect(shortcutDocumentTab).toHaveAttribute('aria-selected','true');
  await expect(measurementDialog).toBeHidden();
  await page.locator('.tiptap:visible').getByText('Saved figure',{exact:true}).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText(' saved-with-hidden-dialog');
  await expect(shortcutDocumentTab).toHaveAccessibleName('figure-reference.md, Unsaved changes');
  await page.keyboard.press('Control+s');
  await expect(shortcutDocumentTab).toHaveAccessibleName('figure-reference.md');
  const referenceSource = await (await page.request.get(
    probeOrigin+'/api/document?path='+encodeURIComponent(shortcutDocumentPath),
    {headers:{Connection:'close'}},
  )).json();
  expect(referenceSource.source).toContain('saved-with-hidden-dialog');
  await barEntry.click();
  await expect(measurementName).toBeFocused();
  await expect(measurementLimit).toHaveValue('12345');
  await page.keyboard.press('Escape');
  await expect(measurementDialog).toBeHidden();
  await expect(editMeasurement).toBeFocused();
  await page.getByRole('button',{name:'Close figure-reference.md',exact:true}).click();

  const editNet = workspace.getByRole('button',{name:'Edit net label'});
  const netPopover = page.getByRole('dialog',{name:'Net label'});
  await editNet.click();
  await expect(netPopover).toBeVisible();
  const svgLabel = workspace.getByText('NET 1',{exact:true});
  const labelBox = await svgLabel.boundingBox();
  const popoverBox = await netPopover.boundingBox();
  expect(Math.abs(labelBox.x + labelBox.width / 2 - popoverBox.x - popoverBox.width / 2)).toBeLessThan(8);
  await workspace.getByText('측정값은 그룹별로 표시됩니다.').click();
  await expect(netPopover).toBeHidden();

  await editNet.click();
  await expect(netPopover).toBeVisible();
  const retainedTrigger = page.getByRole('button',{name:'Edit net label',includeHidden:true});
  const netName = netPopover.getByRole('textbox',{name:'Name'});
  await netName.fill('DRAFT NET');
  await netPopover.getByRole('button',{name:'Open reference document'}).click();
  await expect(documentTab).toHaveAttribute('aria-selected','true');
  await expect(netPopover).toBeHidden();
  await expect(retainedTrigger).toHaveAttribute('aria-expanded','true');
  await barEntry.click();
  await expect(netName).toBeFocused();
  await expect(netName).toHaveValue('DRAFT NET');
  await expect(netPopover.getByRole('alert')).toBeVisible();
  await expect(netName).toHaveAccessibleDescription('Choose a unique net name.');
  await page.keyboard.press('Escape');
  await expect(netPopover).toBeHidden();
  await expect(workspace.getByRole('status').filter({hasText:/^escape$/})).toBeVisible();
  await editNet.click();
  await netPopover.getByRole('button',{name:'Open reference document'}).click();
  await expect(netPopover).toBeHidden();
  await barEntry.click();
  await workspace.getByRole('button',{name:'Edit compact properties'}).click();
  const compactPopover = page.getByRole('dialog',{name:'Compact properties'});
  const compactInput = compactPopover.getByRole('textbox',{name:'Value'});
  const showDetails = compactPopover.getByRole('button',{name:'Show details'});
  const compactHeight = await showDetails.evaluate(el => getComputedStyle(el).height);
  await expect(compactInput).toHaveCSS('height',compactHeight);
  await expect(compactPopover.getByRole('combobox',{name:'Unit'})).toHaveCSS('height',compactHeight);
  const firstFieldPosition = () => compactInput.evaluate(el => {
    const {x,y} = el.getBoundingClientRect();
    return {x,y};
  });
  const heightBeforeDetails = await compactPopover.evaluate(el => el.getBoundingClientRect().height);
  const positionBeforeDetails = await firstFieldPosition();
  await showDetails.click();
  await expect(compactPopover.getByText('Additional settings')).toBeVisible();
  // Allow the positioner's resize observer to apply the new popup dimensions.
  await compactPopover.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await compactPopover.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(heightBeforeDetails);
  expect(await firstFieldPosition()).toEqual(positionBeforeDetails);
  await workspace.getByText('측정값은 그룹별로 표시됩니다.').click();
  await expect(workspace.getByRole('status').filter({hasText:/^outside$/})).toBeVisible();
  await expect(compactPopover).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(compactPopover).toBeHidden();
  const shortValueTrigger = workspace.getByRole('button',{name:'Edit short value'});
  const shortValuePopover = page.getByRole('dialog',{name:'Short value'});
  const amount = shortValuePopover.getByRole('textbox',{name:'Amount'});
  const outsideControl = workspace.getByRole('button',{name:'Outside control'});
  const dismissals = workspace.getByRole('status',{name:'Dismissal requests'});
  await shortValueTrigger.click();
  await expect(amount).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect.poll(() => shortValuePopover.evaluate(el => el.contains(el.ownerDocument.activeElement))).toBe(false);
  await expect(shortValueTrigger).not.toBeFocused();
  await expect(dismissals).toHaveText('focus');
  await expect(shortValuePopover).toBeVisible();
  await amount.focus();
  await shortValueTrigger.focus();
  await expect(dismissals).toHaveText('focus');
  await amount.focus();
  await outsideControl.focus();
  await expect(outsideControl).toBeFocused();
  await expect(dismissals).toHaveText('focus, focus');
  await expect(shortValuePopover).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(shortValuePopover).toBeHidden();
  probeMode = false; revision++;
  // Exercise new parts through actual plugin screen module loading and binding.
  sharedMode=true; revision++;
  await barEntry.click();
  await expect(workspace.getByRole('region',{name:'측정 정보',exact:true})).toBeVisible();
  await expect(netPopover).toBeHidden();
  expect(await workspace.locator('dl.shared-row').count()).toBe(2);
  if(screenshots) for(const [width,theme] of [[1440,'light'],[1440,'dark'],[640,'light']]) {
    await page.setViewportSize({width,height:1100});
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    for(const mode of ['full','narrow']) {
      await expect(workspace.locator('.screen-layout')).toHaveAttribute('data-width',mode);
      await workspace.screenshot({path:`docs/design/assets/settings-parts-1685/plugin-${mode}-${width}-${theme}.png`});
      await workspace.getByRole('button',{name:'폭 바꾸기',exact:true}).click();
    }
  }
  sharedMode=false; revision++;
  // Frame contract: plugin header slots, ordered progress, centered body and sticky title.
  frameMode=true; revision++;
  await expect(workspace.locator('.task-header')).toContainText('Service connected');
  // A screen giving only a description keeps working: the text sits behind ⓘ and no details are drawn.
  const about=workspace.locator('.task-header').getByRole('button',{name:'About this screen',exact:true});
  await expect(about).toHaveAccessibleDescription('Convert source PDFs into readable results.');
  await expect(workspace.locator('.task-header-details')).toHaveCount(0);
  await about.hover();
  await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('Convert source PDFs into readable results.');
  await page.mouse.move(0,0);
  await expect(workspace.locator('li[aria-current="step"]')).toHaveText('1Choose files');
  await page.setViewportSize({width:1440,height:1000});
  await expect.poll(()=>workspace.locator('.task-header').evaluate(n=>{const h=n.querySelector('.task-header-heading').getBoundingClientRect(),a=n.querySelector('.task-header-trailing').getBoundingClientRect();return a.top<h.bottom && a.left>=h.right;})).toBe(true);
  const body=workspace.locator('.screen-layout');
  await expect.poll(()=>body.evaluate(n=>{const r=n.getBoundingClientRect(),p=n.parentElement.getBoundingClientRect();return r.width<p.width && Math.abs((r.left+r.right)-(p.left+p.right))<2;})).toBe(true);
  await workspace.getByRole('button',{name:'Choose PDF',exact:true}).click();
  await expect(workspace.locator('.task-header').getByRole('button',{name:'Finish conversion'})).toBeVisible();
  await expect(workspace.locator('li[aria-current="step"]')).toHaveText('2Convert');
  await expect(workspace.getByRole('progressbar')).toHaveAttribute('aria-valuenow','0.65');
  await workspace.getByText('Source details',{exact:true}).click();
  await workspace.hover(); await page.mouse.wheel(0,600);
  await expect.poll(()=>workspace.evaluate(n=>n.scrollTop>0)).toBe(true);
  await expect.poll(()=>workspace.locator('.task-header').evaluate(n=>{const h=n.getBoundingClientRect(),p=n.closest('.task-surface').getBoundingClientRect();return h.top<=p.top && h.bottom>p.top && h.bottom<p.bottom;})).toBe(true);
  if(screenshots) await page.screenshot({path:'tmp/frame-scrolled.png',mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
  await workspace.evaluate(n=>n.scrollTop=0);
  await workspace.getByText('Source details',{exact:true}).click();
  await page.setViewportSize({width:640,height:1000});
  await expect.poll(()=>workspace.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
  await expect.poll(()=>workspace.locator('.task-header').evaluate(n=>{const h=n.querySelector('.task-header-heading').getBoundingClientRect(),a=n.querySelector('.task-header-trailing').getBoundingClientRect();return a.top>=h.bottom;})).toBe(true);
  if(screenshots) for(const [width,theme] of [[1440,'light'],[1440,'dark'],[640,'light']]) {
    await page.setViewportSize({width,height:1000});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    await workspace.getByRole('button',{name:'Finish conversion'}).click();
    await page.screenshot({path:`tmp/frame-done-${width}-${theme}.png`,mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
    await workspace.getByRole('button',{name:'Convert another PDF'}).click();
    await page.screenshot({path:`tmp/frame-start-${width}-${theme}.png`,mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
    await workspace.getByRole('button',{name:'Choose PDF',exact:true}).click();
    await page.screenshot({path:`tmp/frame-run-${width}-${theme}.png`,mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
  }
  frameMode=false;revision++;
  await expect(workspace.getByRole('button',{name:'Load measurements'})).toBeVisible();
  await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>document.documentElement.dataset.theme='light');
  emptyMode=true;revision++;await page.evaluate(()=>window.dispatchEvent(new Event('plugins-changed')));
  await expect(workspace.getByRole('heading',{name:'Selected measurement'})).toBeVisible();
  if(screenshots) for(const theme of ['light','dark']) {
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    await page.screenshot({path:`tmp/empty-headings-1440-${theme}.png`,mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
  }
  if(screenshots) {
    const scroll=workspace.getByRole('region',{name:'Empty measurements'});
    await scroll.evaluate(n=>n.style.maxWidth='var(--space-16)');
    await page.screenshot({path:'tmp/empty-headings-narrow.png',mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
    await scroll.evaluate(n=>n.style.maxWidth='');
  }
  const emptyTable=workspace.getByRole('region',{name:'Empty measurements'}).locator('table');
  const emptyNotice=workspace.getByRole('status').filter({hasText:'No matching rows.'});
  expect(await emptyNotice.evaluate(n=>n.getBoundingClientRect().width)).toBe(await emptyTable.evaluate(n=>n.getBoundingClientRect().width));
  expect(await workspace.getByRole('heading',{name:'Selected measurement'}).evaluate(n=>Number(getComputedStyle(n).fontWeight)) > await workspace.getByText('Details of the selected measurement.',{exact:true}).evaluate(n=>Number(getComputedStyle(n).fontWeight))).toBe(true);
  emptyMode=false;revision++;await page.evaluate(()=>window.dispatchEvent(new Event('plugins-changed')));
  await expect(workspace.getByRole('button',{name:'Load measurements',exact:true})).toBeVisible();
  await page.evaluate(()=>document.documentElement.dataset.theme='light');
  if(screenshots) {
    for(const [width,theme] of [[1440,'light'],[1440,'dark'],[640,'light']]) {
      await page.setViewportSize({width,height:1000});
      await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
      await workspace.locator('h1').scrollIntoViewIfNeeded();
      await page.screenshot({path:`tmp/consistency-screen-${width}-${theme}.png`,mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
    }
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>document.documentElement.dataset.theme='light');
  }
  await expect(workspace.getByRole('heading',{name:'Measurements',exact:true})).toHaveCount(1);
  const surfaceGeometry = element => { const style=getComputedStyle(element), title=element.querySelector('h1'), rect=element.getBoundingClientRect(), heading=title.getBoundingClientRect(); return {padding:style.padding, background:style.backgroundColor, inset:heading.left-rect.left, top:heading.top-rect.top, font:getComputedStyle(title).fontSize, weight:getComputedStyle(title).fontWeight}; };
  const pluginGeometry=await workspace.evaluate(surfaceGeometry);
  await page.getByTestId('activity-bar').getByRole('button',{name:'Workflows',exact:true}).click();
  await expect(page.locator('.workflow-surface')).toBeVisible();
  expect(await page.locator('.workflow-surface').evaluate(surfaceGeometry)).toEqual(pluginGeometry);
  await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
  const load=workspace.getByRole('button',{name:'Load measurements',exact:true});
  await expect(load).toHaveCSS('background-color',pluginGeometry.background);
  expect(await load.evaluate(n=>{const s=getComputedStyle(n);return parseFloat(s.borderWidth)>0 && s.borderStyle==='solid' && s.borderColor!==s.backgroundColor;})).toBe(true);
  await expect(workspace.locator('th').last()).toHaveCSS('text-align','right');
  expect(await workspace.locator('table').evaluate(table=>{
    const edge=element=>{const text=[...element.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim());const range=document.createRange();range.selectNodeContents(text);return range.getBoundingClientRect().right;};
    return Math.abs(edge(table.querySelector('th:last-child button'))-edge(table.querySelector('tbody tr:first-child td:last-child'))) < 1;
  })).toBe(true);
  await expect(workspace.locator('tbody tr').first().locator('td').last()).toHaveCSS('text-align','right');
  expect(await workspace.locator('.view-table-scroll').evaluate(n=>Math.abs(n.getBoundingClientRect().width-n.closest('.screen-data-table').getBoundingClientRect().width))).toBeLessThan(1);
  const select = workspace.getByRole('combobox',{name:'Display'});
  const fullscreen = page.locator('.app-shell--fullscreen');
  const exitFullscreen = page.getByRole('button', {name:'Exit full screen',exact:true});
  const enterFullscreen = page.getByRole('button', {name:'Full screen',exact:true});
  const titleAssistant = page.locator('.title-actions').getByRole('button', {name:'Assistant',exact:true});
  const assistant = page.getByTestId('assistant-panel');
  const titleButtonBounds = () => page.locator('.title-actions button').evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().toJSON()));
  const normalBounds = await titleButtonBounds();
  const assistantSettings = {provider:'codex', permissionMode:'opened-folders', model:'gpt-6-luna', reasoningEffort:'low'};
  await page.route('**/api/assistant/diagnostics*', route => route.fulfill({json:{provider:'codex', connected:false, checkedAt:0}}));
  await page.route('**/api/assistant/settings', route => route.fulfill({json:assistantSettings}));
  await page.route('**/api/assistant/models*', route => route.fulfill({
    json:{provider:'codex', fullAccessAllowed:false, models:[], updatedAt:1793590000000},
  }));
  await page.route('**/api/assistant/conversations*', route => route.fulfill({json:[]}));
  await page.route('**/api/assistant/environment*', route => route.fulfill({json:{cwd:'C:/assistant', instructions:'C:/assistant/AGENTS.md', skills:[]}}));
  const command = async (name, label = name) => {
    await page.keyboard.press('Control+/');
    const search = page.getByRole('combobox', {name:'Search documents and commands'});
    await search.fill(name);
    await page.getByRole('option', {name:label,exact:true}).click();
    await expect(search).toBeHidden();
  };
  await page.getByRole('button', {name:'Tab actions',exact:true}).click();
  await page.getByRole('menuitem', {name:'View full screen',exact:true}).click();
  await expect(exitFullscreen).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(titleButtonBounds).toEqual(normalBounds);
  await expect(assistant).toBeHidden();
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  for (const part of ['.activity-bar', '.sidebar', '.app-brand', '.command-center-trigger', '.app-header']) {
    await expect(page.locator(part)).toBeHidden();
  }
  await expect.poll(() => workspace.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return [rect.left, rect.top - document.querySelector(".app-titlebar").getBoundingClientRect().bottom, rect.right - innerWidth, rect.bottom - innerHeight];
  })).toEqual([0, 0, 0, 0]);
  await select.press('ArrowDown');
  await select.press('Escape');
  await expect(fullscreen).toBeVisible();
  await workspace.getByRole('button', {name:'Clear measurements',exact:true}).click();
  const fullscreenConfirmation = page.getByRole('dialog', {name:'Clear measurements?'});
  await expect(fullscreenConfirmation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fullscreenConfirmation).toBeHidden();
  await expect(fullscreen).toBeVisible();
  await command('>Settings', 'Settings');
  const settingsModal = page.getByTestId('settings-dialog');
  await expect(settingsModal.getByRole('button', {name:'Appearance & language',exact:true})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settingsModal).toHaveCount(0);
  await expect(workspace).toBeVisible();
  await expect(fullscreen).toBeVisible();
  await command('a.md');
  await expect(page.locator('.tiptap:visible')).toContainText('unsaved-screen-fixture');
  await expect(fullscreen).toBeVisible();
  await command('Measurements');
  await expect(workspace).toBeVisible();
  await titleAssistant.click();
  await expect(assistant).toBeVisible();
  await expect.poll(titleButtonBounds).toEqual(normalBounds);
  await expect.poll(async () => (await workspace.boundingBox()).width + (await assistant.boundingBox()).width).toBe(1440);
  const draft = assistant.locator('textarea');
  await draft.fill('Summarize the measurements.');
  await titleAssistant.click();
  await expect(assistant).toBeHidden();
  await exitFullscreen.click();
  await expect(assistant).toBeHidden();
  await expect(page.locator('.app-header')).toBeVisible();

  await titleAssistant.click();
  await expect(draft).toHaveValue('Summarize the measurements.');
  await enterFullscreen.click();
  await expect(assistant).toBeVisible();
  await expect(draft).toHaveValue('Summarize the measurements.');
  await expect.poll(titleButtonBounds).toEqual(normalBounds);
  await exitFullscreen.click();
  await expect(assistant).toBeVisible();
  await expect(draft).toHaveValue('Summarize the measurements.');

  await page.setViewportSize({width:640, height:900});
  await expect(page.getByRole('dialog', {name:'Assistant'})).toBeVisible();
  const narrowBounds = await titleButtonBounds();
  const searchBounds = await page.locator('.command-center-trigger').boundingBox();
  expect(searchBounds.x + searchBounds.width).toBeLessThanOrEqual(narrowBounds[0].left);
  await enterFullscreen.click();
  await expect(assistant).toBeVisible();
  await expect.poll(titleButtonBounds).toEqual(narrowBounds);
  await expect.poll(async () => (await assistant.boundingBox()).width).toBe(640);
  expect((await assistant.boundingBox()).y).toBeGreaterThanOrEqual(narrowBounds[0].bottom);
  await page.setViewportSize({width:1440, height:900});
  await expect.poll(titleButtonBounds).toEqual(normalBounds);
  await expect.poll(async () => (await workspace.boundingBox()).width + (await assistant.boundingBox()).width).toBe(1440);
  await page.setViewportSize({width:640, height:900});
  await expect.poll(async () => (await assistant.boundingBox()).width).toBe(640);
  await titleAssistant.click();
  await expect(assistant).toBeHidden();
  await page.keyboard.press('Control+Shift+Y');
  await expect(assistant).toBeVisible();
  await command('>Assistant', 'Assistant');
  await expect(assistant).toBeHidden();
  await command('>Assistant', 'Assistant');
  await expect(assistant).toBeVisible();
  await exitFullscreen.click();
  await expect(assistant).toBeVisible();
  await titleAssistant.click();
  await command('a.md');
  await enterFullscreen.click();
  await command('>Find in document', 'Find in document');
  const findInput = page.getByTestId('document-find-input');
  await expect(findInput).toBeFocused();
  expect((await findInput.boundingBox()).width).toBeGreaterThan(80);
  expect((await page.locator('.document-find').boundingBox()).y).toBeGreaterThanOrEqual(narrowBounds[0].bottom);
  await page.keyboard.press('Escape');
  await command('>Exit full screen', 'Exit full screen');
  await barEntry.click();
  await page.setViewportSize({width:1440,height:1000});

  if (screenshots) {
    const capture = async (width, theme, tab) => {
      await page.setViewportSize({width, height:width === 1920 ? 1080 : 900});
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; return document.fonts.ready; }, theme);
      for (const panel of ['closed', 'open']) {
        if (panel === 'open') await titleAssistant.click();
        for (const mode of ['normal', 'fullscreen']) {
          if (mode === 'fullscreen') await enterFullscreen.click();
          await page.mouse.move(0, 75);
          await page.screenshot({path:`tmp/2117/${tab}-${width}-${theme}-${panel}-${mode}.png`});
        }
        await exitFullscreen.click();
        if (panel === 'open') await titleAssistant.click();
      }
    };
    for (const width of [1920, 1440]) {
      for (const theme of ['light', 'dark']) await capture(width, theme, 'plugin');
    }
    await command('a.md');
    await expect(page.locator('.tiptap:visible')).toBeVisible();
    for (const width of [1920, 1440]) {
      for (const theme of ['light', 'dark']) await capture(width, theme, 'document');
    }
    await barEntry.click();
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(() => document.documentElement.dataset.theme = 'light');
  }
  expect(await select.evaluate(n=>n.getBoundingClientRect().height)).toBe(await workspace.getByRole('textbox',{name:'Threshold'}).evaluate(n=>n.getBoundingClientRect().height));
  await select.selectOption('recent'); await expect(select).toHaveValue('recent');
  const confirmTrigger=workspace.getByRole('button',{name:'Clear measurements',exact:true});
  for (const action of ['Cancel','Escape','Clear']) {
    await confirmTrigger.click();
    const confirmation=page.getByRole('dialog',{name:'Clear measurements?'});
    await expect(confirmation.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
    if(action==='Escape') await page.keyboard.press('Escape');
    else await confirmation.getByRole('button',{name:action,exact:true}).click();
    await expect(workspace.locator('output')).toHaveText(String(action==='Clear'));
    await expect(confirmTrigger).toBeFocused();
  }
  const row=workspace.locator('tbody tr').first(), secondRow=workspace.locator('tbody tr').nth(1);
  await row.getByRole('cell').last().click(); await expect(row).toHaveAttribute('aria-selected','true');
  await secondRow.focus(); await page.keyboard.press('Enter'); await expect(secondRow).toHaveAttribute('aria-selected','true');
  await row.focus(); await page.keyboard.press('Space'); await expect(row).toHaveAttribute('aria-selected','true');
  await page.evaluate(()=>{window.open=()=>null;});
  await secondRow.getByRole('link').click(); await expect(row).toHaveAttribute('aria-selected','true');
  // Hidden tooltips must not enlarge the work tab after a normal hover and window resize.
  await workspace.getByRole('figure',{name:'Measurements',exact:true}).locator('.recharts-wrapper').hover();
  await expect(workspace.locator('.recharts-tooltip-wrapper')).toBeVisible();
  await select.hover(); await page.setViewportSize({width:640,height:1000});
  await expect.poll(()=>workspace.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
  await page.setViewportSize({width:1440,height:1000});
  if(screenshots) for(const [width,theme] of [[1440,'light'],[1440,'dark'],[640,'light']]) {
    await page.setViewportSize({width,height:1000}); await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    await workspace.locator('h1').scrollIntoViewIfNeeded();
    await expect.poll(()=>workspace.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
    await page.screenshot({path:`tmp/parts-screen-${width}-${theme}.png`,mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
    await confirmTrigger.click(); await expect(page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
    await page.screenshot({path:`tmp/parts-confirm-${width}-${theme}.png`,mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(n=>getComputedStyle(n).backgroundColor)});
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.setViewportSize({width:1440,height:1000}); await page.evaluate(()=>document.documentElement.dataset.theme='light');
  const controlBottoms=await workspace.locator('.screen-toolbar').first().evaluate(n=>[n.querySelector('input'),n.querySelector('select'),...n.querySelectorAll('button')].map(el=>el.getBoundingClientRect().bottom));
  expect(Math.max(...controlBottoms)-Math.min(...controlBottoms)).toBeLessThan(1);
  await workspace.getByRole('button',{name:'Load measurements'}).click();await expect(workspace.locator('output')).toHaveText('{"points":[10,18,24]}');expect(calls).toBe(1);
  operationFailure=true;await workspace.getByRole('button',{name:'Load measurements'}).click();
  await expect(workspace.locator('output')).toHaveText('invalid_group: Use a group ID. <b>Plain text</b>');
  await expect(workspace.locator('output b')).toHaveCount(0);operationFailure=false;
  await expect(workspace.locator('[data-slot="input"]')).toBeVisible();
  const creation = page.waitForResponse(response=>response.url().endsWith('/api/document')&&response.request().method()==='PUT'&&response.status()===201);
  await workspace.getByRole('button',{name:'Save document',exact:true}).click();
  const createdResponse=await creation;
  const creationInput=createdResponse.request().postDataJSON();
  documentPath=(await createdResponse.json()).path;
  await expect(page.locator('.tiptap:visible')).toContainText('18');
  await expect(page.locator('.tiptap:visible')).toContainText('24');
  await expect(page.locator('.tiptap:visible strong')).toContainText('Measured values');
  const figure = page.locator('.tiptap:visible figure').filter({hasText:'Saved chart'});
  await expect(figure).toBeVisible();
  await expect.poll(()=>figure.locator('img').evaluate(image=>image.complete && image.naturalWidth > 0)).toBe(true);
  await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
  await workspace.getByRole('button',{name:'Save document',exact:true}).click();
  await expect(workspace.locator('output')).toContainText('file already exists');
  // A separately saved copy has a fresh document-scoped image URL: the ordinary tab
  // must not supply an already decoded tall image to the delayed-loading regression.
  const origin=page.url().split('/').slice(0,3).join('/');
  const previewTable = creationInput.authoring.inputs[0].blocks.find(block=>block.kind==='table');
  previewTable.rows[2][11] = '24\nNominal';
  previewTable.notes = ['a. Measured at full load.'];
  creationInput.authoring.inputs[0].blocks.find(block=>block.content?.some(item=>item.kind==='reference')).content.push(
    {kind:'text',text:' or '},{kind:'link',url:'#complex',children:[{kind:'text',text:'see the complex equation'}]});
  const copy=await page.request.put(origin+'/api/document',{headers:{Connection:'close',Origin:origin},data:{...creationInput,path:documentPath.replace(/\.md$/,'-preview.md')}});
  expect(copy.status()).toBe(201);documentPath=(await copy.json()).path;
  const inspected = pluginFixture.cli(['inspect',documentPath]);
  // These are the CLI's actual Core NodePaths, passed to the plugin unchanged.
  tableCell = inspected.nodes.find(node=>node.type==='cell'&&node.text==='18').path;
  firstCell = inspected.nodes.find(node=>node.type==='cell'&&node.text==='Source 1').path;
  const response = await page.request.get(page.url().split('/').slice(0,3).join('/')+'/api/document?path='+encodeURIComponent(documentPath),{headers:{Connection:'close'}});
  const saved = await response.json(); documentRevision=saved.revision;
  firstPath = saved.document.blocks[0].path;
  expect(inspected.revision).toBe(saved.revision);
  lastPath = inspected.nodes.filter(node=>node.type==='paragraph').at(-1).path;
  complexPath=inspected.nodes.find(node=>node.type==='equation'&&node.label==='complex').path;
  definitionPath=inspected.nodes.find(node=>node.type==='footnote'&&node.label==='evidence').path;
  callPath=inspected.nodes.find(node=>node.type==='paragraph'&&node.text.startsWith('Evidence call')).path;
  const tallName=saved.document.blocks.find(block=>block.block==='figure'&&block.imageAlt==='Delayed height').imageUrl.split('/').at(-1);
  let releaseTall, tallArrived;const tallGate=new Promise(resolve=>{releaseTall=resolve;});const tallRequested=new Promise(resolve=>{tallArrived=resolve;});
  const delayTall=async route=>{tallArrived();await tallGate;await route.continue().catch(()=>{});};
  await page.route('**/*'+tallName+'*',delayTall);
  const viewStarted=Date.now();
  // Native anchoring can conceal a one-shot navigation bug. The component must
  // also follow late layout when its embedding/browser does not anchor scrolling.
  await page.addStyleTag({content:'.screen-document-view-scroll {overflow-anchor:none}'});
  documentMode=true;revision++;
  const preview = workspace.getByRole('region',{name:'Document preview content',exact:true});
  await expect(preview).toContainText('Fixed sample block 399');
  const viewLoadMs=Date.now()-viewStarted;
  await expect(preview.locator('table')).toContainText('18');
  await expect(preview.locator('[data-table-cell]').filter({hasText:/24\s*Nominal/}).locator('br')).toHaveCount(1);
  await expect(preview.locator('[data-table-note]')).toHaveText('a. Measured at full load.');
  await expect(preview.getByTestId('equation-preview').first().locator('.katex')).toBeVisible();
  await expect(preview.getByTestId('cross-reference')).toContainText('(1)');
  await expect.poll(()=>preview.locator('figure img').first().evaluate(image=>image.complete&&image.naturalWidth>0)).toBe(true);
  await expect(preview.locator('[contenteditable="true"]')).toHaveCount(0);
  await preview.focus();await page.keyboard.press('Control+s');
  const highlight=workspace.getByTestId('document-view-highlight');
  const inViewport=()=>highlight.evaluate(node=>{const view=node.closest('.screen-document-view-scroll'),r=node.getBoundingClientRect(),v=view.getBoundingClientRect();return r.top>=v.top&&r.top+Math.min(r.height,view.clientHeight-32)<=v.bottom;});
  let initialHighlightMs, afterImageMs, initialTop;
  try {
    await tallRequested;await expect(highlight).toBeVisible();await expect.poll(inViewport).toBe(true);
    initialHighlightMs=Date.now()-viewStarted;initialTop=await highlight.evaluate(node=>node.offsetTop);
    const released=Date.now();releaseTall();
    await expect.poll(()=>preview.locator('img[alt="Delayed height"]').evaluate(image=>image.complete&&image.naturalHeight===960)).toBe(true);
    await expect.poll(()=>highlight.evaluate(node=>node.offsetTop)).toBeGreaterThan(initialTop+480);
    await expect.poll(inViewport).toBe(true);afterImageMs=Date.now()-released;
  } finally {releaseTall();await page.unroute('**/*'+tallName+'*',delayTall);}
  await withBlockHover(page, async () => {
    const equation = preview.locator('.equation').last();
    await equation.hover();
    const hover = preview.getByTestId('block-hover-outline');
    await expect(hover).toBeVisible();
    await expect.poll(() => highlight.evaluate(node => {
      const rect = node.getBoundingClientRect();
      const hovered = node.closest('.screen-document-view').querySelector('.block-hover-outline');
      const hoverRect = hovered.getBoundingClientRect();
      const stroke = getComputedStyle(node, '::after');
      const hoverStroke = getComputedStyle(hovered);
      const painted = [rect.top + parseFloat(stroke.top), rect.right - parseFloat(stroke.right),
        rect.bottom - parseFloat(stroke.bottom), rect.left + parseFloat(stroke.left)];
      return stroke.content !== 'none' && stroke.borderRadius === hoverStroke.borderRadius
        && stroke.boxShadow !== hoverStroke.boxShadow
        && painted.every((edge, i) => Math.abs(edge - [hoverRect.top, hoverRect.right, hoverRect.bottom, hoverRect.left][i]) < 1);
    })).toBe(true);
  });
  if (screenshots) {
    const sidebar = page.locator('.sidebar');
    const capture = async theme => page.screenshot({path:`tmp/document-view-block-1440-${theme}.png`,mask:[sidebar],
      maskColor:await sidebar.evaluate(node=>getComputedStyle(node).backgroundColor)});
    await capture('light');
    await page.getByTestId('activity-bar').getByRole('button',{name:'Color mode: Light',exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await capture('dark');
    await page.getByTestId('activity-bar').getByRole('button',{name:'Color mode: Dark',exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  }
  // The plugin owns a two-column layout; hover must use the preview's compact paper inset.
  await withBlockHover(page, async () => {
    const paragraph=preview.locator('.tiptap > p').filter({hasText:'Fixed sample block 399'});
    await paragraph.hover();
    await expect(preview.getByTestId('block-hover-outline')).toBeVisible();
    if(screenshots) await page.screenshot({path:'tmp/hover-1712-plugin-1440.png',mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(node=>getComputedStyle(node).backgroundColor)});
    await expect.poll(()=>paragraph.evaluate(node=>{
      const block=node.getBoundingClientRect(),outline=node.closest('.document').querySelector('.block-hover-outline').getBoundingClientRect();
      const probe=document.createElement('span');probe.style.padding='var(--space-block-hover-block) var(--space-block-hover-inline)';probe.style.position='absolute';probe.style.visibility='hidden';node.closest('.document').append(probe);
      const style=getComputedStyle(probe),inline=parseFloat(style.paddingLeft),vertical=parseFloat(style.paddingTop);probe.remove();
      return Math.max(Math.abs(outline.left-block.left+inline),Math.abs(outline.right-block.right-inline),Math.abs(outline.top-block.top+vertical),Math.abs(outline.bottom-block.bottom-vertical));
    })).toBeLessThan(2);
  });
  const wideTargetTop=await highlight.evaluate(node=>node.offsetTop);
  await workspace.getByRole('button',{name:'Toggle narrow preview',exact:true}).click();
  await expect.poll(()=>preview.evaluate(node=>node.clientWidth)).toBeLessThanOrEqual(260);
  await expect.poll(()=>highlight.evaluate(node=>node.offsetTop)).toBeGreaterThan(wideTargetTop+480);await expect.poll(inViewport).toBe(true);
  const narrowTargetTop=await highlight.evaluate(node=>node.offsetTop);
  await workspace.getByRole('button',{name:'Toggle narrow preview',exact:true}).click();
  await expect.poll(()=>highlight.evaluate(node=>node.offsetTop)).toBeLessThan(narrowTargetTop-480);await expect.poll(inViewport).toBe(true);
  await workspace.getByRole('button',{name:'Go to endnote definition',exact:true}).click();await expect.poll(inViewport).toBe(true);
  const definition=preview.getByTestId('footnote-definition');
  await expect.poll(()=>highlight.evaluate(node=>Math.abs(node.getBoundingClientRect().top-node.closest('.screen-document-view').querySelector('[data-footnote-definition]').getBoundingClientRect().top))).toBeLessThan(2);
  const oldDefinitionTop=await highlight.evaluate(node=>node.offsetTop);
  const lateMathStyle=await page.addStyleTag({content:'.screen-document-view .katex {font-size:200%}'});
  await expect.poll(()=>highlight.evaluate(node=>node.offsetTop)).toBeGreaterThan(oldDefinitionTop);await expect.poll(inViewport).toBe(true);
  await workspace.getByRole('button',{name:'Go to endnote call',exact:true}).click();await expect.poll(inViewport).toBe(true);
  await expect.poll(()=>highlight.evaluate(node=>Math.abs(node.getBoundingClientRect().top-[...node.closest('.screen-document-view').querySelectorAll('p')].find(p=>p.textContent.startsWith('Evidence call')).getBoundingClientRect().top))).toBeLessThan(2);
  await workspace.getByRole('button',{name:'Go to complex equation',exact:true}).click();await expect.poll(inViewport).toBe(true);
  await preview.hover();await page.mouse.wheel(0,-1600);
  const belowViewport=()=>highlight.evaluate(node=>node.getBoundingClientRect().top-node.closest('.screen-document-view-scroll').getBoundingClientRect().bottom);
  await expect.poll(belowViewport).toBeGreaterThan(0);
  await workspace.getByRole('button',{name:'Toggle narrow preview',exact:true}).click();
  await expect.poll(()=>preview.evaluate(node=>node.clientWidth)).toBeLessThanOrEqual(260);await expect.poll(belowViewport).toBeGreaterThan(0);
  await lateMathStyle.evaluate(node=>node.remove());
  await workspace.getByRole('button',{name:'Toggle narrow preview',exact:true}).click();
  await workspace.getByRole('button',{name:'Go to table cell',exact:true}).click();
  await expect(workspace.getByTestId('document-view-highlight')).toBeVisible();
  await expect(highlight).toHaveAttribute('data-target-kind','cell');
  await expect.poll(()=>highlight.evaluate(node=>{const a=node.getBoundingClientRect(),b=node.closest('.screen-document-view').querySelector('table').rows[1].cells[11].getBoundingClientRect();return Math.max(...['top','left','width','height'].map(key=>Math.abs(a[key]-b[key])));})).toBeLessThan(2);
  // A Host write updates the already-mounted plugin document view without reopening it.
  const setResponse = await page.request.post(origin + '/api/highlight-sets', {headers:{Connection:'close',Origin:origin},
    data:{action:'create',name:'Preview terms',path:documentPath,words:[{text:'fixed sample',color:'violet'}]}});
  expect(setResponse.status()).toBe(200);
  await expect(preview.locator('.highlight-word[data-highlight="violet"]').first()).toHaveText('Fixed sample');
  // Read-only DocumentView uses the same table spacing policy as Read mode.
  expect(await preview.locator('.table-grid').evaluate(el=>{
    const css=getComputedStyle(el);return parseFloat(css.paddingBottom)===0&&parseFloat(css.paddingRight)===0;
  })).toBe(true);
  const tableScroll=preview.locator('.table-scroll');
  const cellIsVisible=()=>highlight.evaluate(node=>{const c=node.getBoundingClientRect(),s=node.closest('.screen-document-view').querySelector('.table-scroll').getBoundingClientRect();return c.left>=s.left&&c.right<=s.right;});
  await expect.poll(()=>tableScroll.evaluate(node=>node.scrollLeft)).toBeGreaterThan(0);await expect.poll(cellIsVisible).toBe(true);
  // The table scroll owner must receive the gesture, and its clipped highlight must
  // neither force a return after reflow nor enlarge the enclosing document viewport.
  await tableScroll.hover();await page.mouse.wheel(-2000,0);
  await expect.poll(()=>tableScroll.evaluate(node=>node.scrollLeft)).toBe(0);await expect.poll(cellIsVisible).toBe(false);
  await workspace.getByRole('button',{name:'Toggle narrow preview',exact:true}).click();
  await expect.poll(()=>preview.evaluate(node=>node.clientWidth)).toBeLessThanOrEqual(260);
  await expect.poll(()=>tableScroll.evaluate(node=>node.scrollLeft)).toBe(0);
  await expect.poll(()=>highlight.evaluate(node=>{const clip=node.parentElement.getBoundingClientRect(),s=node.closest('.screen-document-view').querySelector('.table-scroll').getBoundingClientRect();return Math.max(...['left','right','top'].map(key=>Math.abs(clip[key]-s[key])));})).toBeLessThan(2);
  await expect.poll(()=>preview.evaluate(node=>node.scrollWidth<=node.clientWidth+1), {message:'Narrow document preview has no horizontal overflow after the table highlight reflows'}).toBe(true);
  expect(await tableScroll.evaluate(node=>node.scrollLeft)).toBe(0);
  await workspace.getByRole('button',{name:'Toggle narrow preview',exact:true}).click();
  await workspace.getByRole('button',{name:'Go to last block',exact:true}).click();
  await workspace.getByRole('button',{name:'Go to table cell',exact:true}).click();await expect.poll(cellIsVisible).toBe(true);
  for(const width of [1440,640]) {
    await page.setViewportSize({width,height:1000});
    await expect.poll(cellIsVisible).toBe(true);
    await expect.poll(()=>preview.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
    if(screenshots) await page.screenshot({path:`tmp/document-view-wide-${width}-light.png`,mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(node=>getComputedStyle(node).backgroundColor)});
  }
  await page.setViewportSize({width:1440,height:1000});
  const lightPaper=await preview.evaluate(node=>getComputedStyle(node).backgroundColor);
  await page.getByTestId('activity-bar').getByRole('button',{name:'Color mode: Light',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect.poll(()=>preview.evaluate(node=>getComputedStyle(node).backgroundColor)).not.toBe(lightPaper);
  if(screenshots) await page.screenshot({path:'tmp/document-view-wide-1440-dark.png',mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(node=>getComputedStyle(node).backgroundColor)});
  await page.setViewportSize({width:640,height:1000});await expect.poll(inViewport).toBe(true);
  if(screenshots) await page.screenshot({path:'tmp/document-view-wide-640-dark.png',mask:[page.locator('.sidebar')],maskColor:await page.locator('.sidebar').evaluate(node=>getComputedStyle(node).backgroundColor)});
  await page.setViewportSize({width:1440,height:1000});
  if (screenshots) {
    const sidebar = page.locator('.sidebar');
    await workspace.getByRole('button',{name:'Go to first cell',exact:true}).click();
    await expect.poll(cellIsVisible).toBe(true);
    for (const theme of ['dark', 'light']) {
      for (const width of [1440,640]) {
        await page.setViewportSize({width,height:1000});
        await expect.poll(cellIsVisible).toBe(true);
        await page.screenshot({path:`tmp/document-view-first-cell-${width}-${theme}.png`,mask:[sidebar],
          maskColor:await sidebar.evaluate(node=>getComputedStyle(node).backgroundColor)});
      }
      await page.getByTestId('activity-bar').getByRole('button',{name:`Color mode: ${theme === 'dark' ? 'Dark' : 'Light'}`,exact:true}).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme === 'dark' ? 'light' : 'dark');
    }
    await page.setViewportSize({width:1440,height:1000});
    await openPath(page,documentPath);
    const editor = page.locator('.tiptap:visible');
    const cell = editor.locator('table tr').nth(1).locator('td').last();
    const equation = editor.locator('.equation').last();
    const capture = async (kind, theme) => page.screenshot({path:`tmp/editor-${kind}-1440-${theme}.png`,mask:[sidebar],
      maskColor:await sidebar.evaluate(node=>getComputedStyle(node).backgroundColor)});
    for (const theme of ['dark', 'light']) {
      await equation.getByTestId('equation-preview').click();
      await expect(equation).toHaveAttribute('data-selected','true');
      await capture('block', theme);
      await cell.scrollIntoViewIfNeeded();
      // Place the caret inside the math-only cell, where clicking can select the formula atom.
      await cell.evaluate(node => {
        const editor = node.closest('.tiptap').editor;
        editor.chain().focus().setTextSelection(editor.view.posAtDOM(node, 0)).run();
      });
      await expect(cell).toHaveAttribute('data-current-cell','true');
      await capture('cell', theme);
      await page.getByTestId('activity-bar').getByRole('button',{name:`Color mode: ${theme === 'dark' ? 'Dark' : 'Light'}`,exact:true}).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme === 'dark' ? 'light' : 'dark');
    }
    await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
    await workspace.getByRole('button',{name:'Go to table cell',exact:true}).click();
    await expect.poll(cellIsVisible).toBe(true);
  }
  await page.getByTestId('activity-bar').getByRole('button',{name:'Color mode: Dark',exact:true}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  const tableCellPaint = await highlight.evaluate(node => {
    const style = getComputedStyle(node);
    return [style.outlineStyle, style.outlineWidth, style.outlineOffset, style.backgroundColor];
  });
  expect(tableCellPaint).toEqual(['solid', '2px', '-2px', 'rgba(0, 0, 0, 0)']);
  await workspace.getByRole('button',{name:'Go to first block',exact:true}).click();
  await expect(highlight).toHaveAttribute('data-target-kind','block');
  await expect.poll(() => highlight.evaluate(node => {
    const view = node.closest('.screen-document-view-scroll');
    const clip = view.getBoundingClientRect();
    const block = node.getBoundingClientRect();
    const outline = getComputedStyle(node, '::after');
    return block.top + parseFloat(outline.top) >= clip.top + view.clientTop
      && block.left + parseFloat(outline.left) >= clip.left + view.clientLeft;
  })).toBe(true);
  if (screenshots) {
    const sidebar = page.locator('.sidebar');
    await page.screenshot({path:'tmp/document-view-first-block-1440-light.png',mask:[sidebar],
      maskColor:await sidebar.evaluate(node=>getComputedStyle(node).backgroundColor)});
  }
  await workspace.getByRole('button',{name:'Go to complex equation',exact:true}).click();await expect.poll(inViewport).toBe(true);
  const rereadStarted=Date.now();
  const reread=page.waitForResponse(response=>response.request().method()==='GET'&&response.url().includes('/api/document?')&&decodeURIComponent(response.url()).includes(documentPath));
  await workspace.getByRole('button',{name:'Read again',exact:true}).click();await reread;
  await expect(preview).toContainText('Fixed sample block 399');await expect.poll(inViewport).toBe(true);
  const normalNavigationMs=Date.now()-rereadStarted;
  await workspace.getByRole('button',{name:'Go to last block',exact:true}).click();
  await expect.poll(()=>preview.evaluate(node=>node.scrollTop)).toBeGreaterThan(0);
  await page.evaluate(value=>globalThis.__expectedLayout=value,{revision:documentRevision,paths:saved.document.blocks.map(block=>block.path)});
  // Public geometry includes all intersecting top-level blocks, in viewport CSS pixels.
  const layoutMatches=()=>preview.evaluate(node=>{
    const layout=globalThis.__viewLayouts?.at(-1), top=node.getBoundingClientRect().top+node.clientTop;
    const actual=[...node.querySelector('.tiptap').children]
      .map((child,index)=>{const r=child.getBoundingClientRect();return {path:globalThis.__expectedLayout.paths[index],top:r.top-top,bottom:r.bottom-top};})
      .filter(block=>block.top<node.clientHeight&&block.bottom>0);
    return !!layout && layout.revision===globalThis.__expectedLayout.revision && layout.height===node.clientHeight && actual.length>0 && actual.length===layout.blocks.length
      && actual.every((block,index)=>JSON.stringify(block.path)===JSON.stringify(layout.blocks[index].path)&&Math.abs(block.top-layout.blocks[index].top)<=1&&Math.abs(block.bottom-layout.blocks[index].bottom)<=1);
  });
  await expect.poll(layoutMatches).toBe(true);
  const toggleFill = workspace.getByRole('button',{name:'Toggle fill height',exact:true});
  await expect(preview).toHaveCSS('height','480px');
  await page.setViewportSize({width:1440,height:1000});
  await toggleFill.click();
  const filled = () => preview.evaluate(node => {
    const tab = node.closest('.view-workspace'), pane = node.getBoundingClientRect();
    const source = node.closest('.screen-document-view').parentElement.previousElementSibling.getBoundingClientRect();
    return Math.abs(pane.bottom - tab.getBoundingClientRect().bottom) <= 1 &&
      Math.abs(pane.top - source.top) <= 1 && Math.abs(pane.bottom - source.bottom) <= 1 &&
      tab.scrollHeight <= tab.clientHeight + 1 && tab.scrollWidth <= tab.clientWidth + 1;
  });
  await expect.poll(filled).toBe(true);
  await expect.poll(layoutMatches).toBe(true);
  const tall = await preview.evaluate(node => node.clientHeight);
  await page.setViewportSize({width:1440,height:700});
  await expect.poll(filled).toBe(true);
  await expect.poll(() => preview.evaluate(node => node.clientHeight)).toBe(tall - 300);
  await expect.poll(layoutMatches).toBe(true);
  await workspace.getByRole('button',{name:'Go to complex equation',exact:true}).click();
  await expect.poll(inViewport).toBe(true);
  await workspace.getByRole('button',{name:'Toggle preview scale',exact:true}).click();
  await expect.poll(layoutMatches).toBe(true);
  await expect(preview.locator('.document')).toHaveCSS('zoom','0.5');
  await workspace.getByRole('button',{name:'Toggle preview scale',exact:true}).click();
  await page.setViewportSize({width:640,height:700});
  await expect.poll(filled).toBe(true);
  await expect.poll(layoutMatches).toBe(true);
  await workspace.getByRole('button',{name:'Go to first block',exact:true}).click();
  await expect.poll(inViewport).toBe(true);
  await page.evaluate(() => { window.__viewScroll = []; });
  await preview.hover();
  await page.mouse.wheel(0,400);
  await expect.poll(() => page.evaluate(() => {
    const [before, last] = window.__viewScroll.slice(-2);
    return before && last && JSON.stringify(before.path) === JSON.stringify(last.path) ? last.revision : undefined;
  })).toBe(documentRevision);
  await expect.poll(layoutMatches).toBe(true);
  await toggleFill.click();
  await expect(preview).toHaveCSS('height','480px');
  await page.setViewportSize({width:1440,height:1000});
  // Public callbacks report user input, never target navigation or text selection.
  await page.evaluate(()=>{window.__viewScroll=[];window.__viewClicks=[];});
  const call=preview.locator('.tiptap > p').filter({hasText:'Evidence call'});
  const readingPosition=await call.evaluate(node=>{
    const view=node.closest('.screen-document-view-scroll');
    view.scrollTop+=node.getBoundingClientRect().top-view.getBoundingClientRect().top-120;
    return view.scrollTop;
  });
  await workspace.getByRole('button',{name:'Go to endnote call',exact:true}).click();
  await expect.poll(inViewport).toBe(true);
  await expect.poll(()=>highlight.evaluate(node=>Math.abs(node.getBoundingClientRect().top-[...node.closest('.screen-document-view').querySelectorAll('p')].find(p=>p.textContent.startsWith('Evidence call')).getBoundingClientRect().top))).toBeLessThan(2);
  if(screenshots) {
    const sidebar=page.locator('.sidebar');
    const capture=async theme=>page.screenshot({path:`tmp/visible-target-1440-${theme}.png`,mask:[sidebar],maskColor:await sidebar.evaluate(node=>getComputedStyle(node).backgroundColor)});
    await capture('light');
    await page.getByTestId('activity-bar').getByRole('button',{name:'Color mode: Light',exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await capture('dark');
    await page.getByTestId('activity-bar').getByRole('button',{name:'Color mode: Dark',exact:true}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  }
  expect(await preview.evaluate(node=>node.scrollTop)).toBe(readingPosition);
  await workspace.getByRole('button',{name:'Follow call without highlight',exact:true}).click();
  await expect(highlight).toHaveCount(0);
  await expect.poll(()=>call.evaluate(node=>Math.abs(node.getBoundingClientRect().top-node.closest('.screen-document-view-scroll').getBoundingClientRect().top-1))).toBeLessThan(2);
  await page.waitForTimeout(250); // Negative assertion spans the settled scroll-report window.
  expect(await page.evaluate(()=>window.__viewScroll)).toEqual([]);
  // target.top places the target top at a visible height after the preview scale (#1760).
  const targetOffset=()=>highlight.evaluate(node=>{const view=node.closest('.screen-document-view-scroll');return node.getBoundingClientRect().top-view.getBoundingClientRect().top-view.clientTop;});
  await workspace.getByRole('button',{name:'Place complex equation at 120',exact:true}).click();
  await expect.poll(async()=>Math.abs(await targetOffset()-120)).toBeLessThan(2);
  // Scroll reports re-render the screen with an equal inline target; the user's wheel position stays.
  await page.evaluate(()=>{window.__viewScroll=[];});
  await preview.hover();
  await page.mouse.wheel(0,350);
  await expect.poll(()=>page.evaluate(()=>{const [before,last]=window.__viewScroll.slice(-2);return !!last&&JSON.stringify(before.path)===JSON.stringify(last.path);})).toBe(true);
  const wheeled=await preview.evaluate(node=>node.scrollTop);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(wheeled).toBeGreaterThan(0);
  expect(Math.abs(await targetOffset()-120)).toBeGreaterThan(100);
  expect(await preview.evaluate(node=>node.scrollTop)).toBe(wheeled);
  // With top, highlight changes only the highlight and never the scroll position.
  await workspace.getByRole('button',{name:'Hide target highlight',exact:true}).click();
  await expect(highlight).toHaveCount(0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await preview.evaluate(node=>node.scrollTop)).toBe(wheeled);
  await workspace.getByRole('button',{name:'Toggle preview scale',exact:true}).click();
  await expect(preview.locator('.document')).toHaveCSS('zoom','0.5');
  await workspace.getByRole('button',{name:'Place complex equation at 240',exact:true}).click();
  await expect.poll(async()=>Math.abs(await targetOffset()-240)).toBeLessThan(2);
  await workspace.getByRole('button',{name:'Toggle preview scale',exact:true}).click();
  await expect(preview.locator('.document')).toHaveCSS('zoom','1');
  await workspace.getByRole('button',{name:'Follow call without highlight',exact:true}).click();
  await expect.poll(()=>call.evaluate(node=>Math.abs(node.getBoundingClientRect().top-node.closest('.screen-document-view-scroll').getBoundingClientRect().top-1))).toBeLessThan(2);
  await expect.poll(layoutMatches).toBe(true);
  await workspace.getByRole('button',{name:'Toggle narrow preview',exact:true}).click();
  await expect.poll(layoutMatches).toBe(true);
  await workspace.getByRole('button',{name:'Toggle narrow preview',exact:true}).click();
  await expect.poll(layoutMatches).toBe(true);
  await call.click();
  await expect.poll(()=>page.evaluate(()=>window.__viewClicks.at(-1))).toEqual({revision:documentRevision,path:callPath});
  const clickedBeforeDrag=await page.evaluate(()=>window.__viewClicks.length);
  const callBox=await call.boundingBox();
  await page.mouse.move(callBox.x+4,callBox.y+10);await page.mouse.down();
  await page.mouse.move(callBox.x+130,callBox.y+10,{steps:12});await page.mouse.up();
  expect(await page.evaluate(()=>window.__viewClicks.length)).toBe(clickedBeforeDrag);
  await preview.hover();await page.mouse.wheel(0,400);
  await expect.poll(()=>page.evaluate(()=>window.__viewScroll.length)).toBeGreaterThan(0);
  await expect.poll(()=>preview.evaluate(node=>{
    const top=node.getBoundingClientRect().top;
    const block=[...node.querySelector('.tiptap').children].find(child=>child.hasAttribute('data-source-path')&&child.getBoundingClientRect().bottom>top);
    const visiblePath=block?.getAttribute('data-source-path').split(',').map(Number);
    const reports=window.__viewScroll;
    // The final report repeats the last changed block, at the actual viewport position.
    return reports.length>=2 && JSON.stringify(reports.at(-1).path)===JSON.stringify(visiblePath)
      && JSON.stringify(reports.at(-1).path)===JSON.stringify(reports.at(-2).path);
  })).toBe(true);
  await expect.poll(layoutMatches).toBe(true);
  const reported=await page.evaluate(()=>window.__viewScroll);
  expect(reported.every(item=>item.revision===documentRevision)).toBe(true);
  const wideImage=preview.locator('figure img').first();
  const wideWidth=await wideImage.evaluate(node=>node.getBoundingClientRect().width);
  // One representative reduction: retain the reading block, then navigate and click.
  const beforeScale=await page.evaluate(()=>globalThis.__viewLayouts.at(-1).blocks[0].path);
  await workspace.getByRole('button',{name:'Toggle preview scale',exact:true}).click();
  await expect.poll(layoutMatches).toBe(true);
  await expect.poll(()=>page.evaluate(()=>globalThis.__viewLayouts.at(-1).blocks[0].path)).toEqual(beforeScale);
  await expect.poll(()=>page.evaluate(()=>globalThis.__viewLayouts.at(-1).blocks[0].path)).toEqual(beforeScale);
  await expect.poll(async()=>Math.abs((await wideImage.evaluate(node=>node.getBoundingClientRect().width))-wideWidth*0.5)).toBeLessThanOrEqual(2);
  await wideImage.scrollIntoViewIfNeeded();
  await expect.poll(layoutMatches).toBe(true);
  await workspace.getByRole('button',{name:'Go to table cell',exact:true}).click();
  await expect(highlight).toHaveAttribute('data-target-kind','cell');
  await expect.poll(layoutMatches).toBe(true);
  await expect.poll(()=>highlight.evaluate(node=>{
    const r=node.getBoundingClientRect(),cell=node.closest('.screen-document-view').querySelector('table tr:nth-child(2) td:last-child').getBoundingClientRect();
    return Math.max(Math.abs(r.top-cell.top),Math.abs(r.left-cell.left),Math.abs(r.width-cell.width),Math.abs(r.height-cell.height));
  })).toBeLessThanOrEqual(1);
  await withBlockHover(page, async () => {
    const table=preview.locator('.table-block');await table.hover();
    await expect(preview.getByTestId('block-hover-outline')).toBeVisible();
    await expect.poll(()=>table.evaluate(node=>{
      const block=node.getBoundingClientRect(),host=node.closest('.document'),outline=host.querySelector('.block-hover-outline').getBoundingClientRect();
      const probe=document.createElement('span');probe.style.padding='var(--space-block-hover-block) var(--space-block-hover-inline)';host.append(probe);
      const style=getComputedStyle(probe),vertical=parseFloat(style.paddingTop)*0.5;probe.remove();
      return Math.max(Math.abs(outline.top-block.top+vertical),Math.abs(outline.bottom-block.bottom-vertical));
    })).toBeLessThanOrEqual(1);
  });
  await preview.locator('table tr').nth(1).locator('td').last().click();
  await expect.poll(()=>page.evaluate(()=>window.__viewClicks.at(-1)?.path)).toEqual(saved.document.blocks.find(block=>block.block==='table').path);
  await preview.locator('figure img').first().click();
  await expect.poll(()=>page.evaluate(()=>window.__viewClicks.at(-1)?.path)).toEqual(saved.document.blocks.find(block=>block.block==='figure').path);
  await workspace.getByRole('button',{name:'Toggle preview scale',exact:true}).click();
  await expect.poll(layoutMatches).toBe(true);
  const clicksBeforeReference=await page.evaluate(()=>window.__viewClicks.length);
  await preview.getByTestId('cross-reference').click();
  expect(await page.evaluate(()=>window.__viewClicks.length)).toBe(clicksBeforeReference);
  const fragment = preview.getByRole('link',{name:'see the complex equation'});
  await fragment.hover();
  await expect(preview.getByTestId('target-preview').locator('.katex').first()).toBeVisible();
  await fragment.click();
  await expect(preview.getByTestId('link-target-outline')).toBeInViewport();
  await expect(preview.locator(`[data-source-path="${complexPath.join(',')}"]`).first()).toBeInViewport();
  expect(await page.evaluate(()=>window.__viewClicks.length)).toBe(clicksBeforeReference);

  await workspace.getByRole('button',{name:'Go to last block',exact:true}).click();
  const scrollBeforeStale=await preview.evaluate(node=>node.scrollTop);
  await workspace.getByRole('button',{name:'Use stale target',exact:true}).click();
  await expect(workspace.locator('output')).toHaveText('Saved document changed');
  expect(await preview.evaluate(node=>node.scrollTop)).toBe(scrollBeforeStale);
  await expect(workspace.getByTestId('document-view-highlight')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>globalThis.__viewLayouts?.at(-1)?.blocks)).toEqual([]);
  const staleEvents=await page.evaluate(()=>[window.__viewScroll.length,window.__viewClicks.length]);
  await preview.hover();await page.mouse.wheel(0,-300);
  await preview.locator('.tiptap > p').filter({hasText:'Fixed sample block 399'}).click();
  await page.waitForTimeout(250);
  expect(await page.evaluate(()=>[window.__viewScroll.length,window.__viewClicks.length])).toEqual(staleEvents);
  await workspace.getByRole('button',{name:'Unknown target',exact:true}).click();
  await expect(workspace.locator('output')).toHaveText('Target not found');
  await expect(workspace.getByTestId('document-view-highlight')).toHaveCount(0);
  const paragraph = saved.document.blocks.find(block=>block.block==='paragraph');
  const changed = await page.request.post(page.url().split('/').slice(0,3).join('/')+'/api/document',{headers:{Connection:'close',Origin:page.url().split('/').slice(0,3).join('/')},data:{path:documentPath,revision:saved.revision,base:{source:saved.source},paragraphs:[{path:paragraph.path,content:[{kind:'text',text:'Externally changed sample'}]}]}});
  expect(changed.ok(),await changed.text()).toBe(true);
  await expect(preview).not.toContainText('Externally changed sample');
  await workspace.getByRole('button',{name:'Read again',exact:true}).click();
  await expect(preview).toContainText('Externally changed sample');
  await workspace.getByRole('button',{name:'Go to last block',exact:true}).click();
  await expect(workspace.locator('output')).toHaveText('Ready');
  await workspace.getByRole('button',{name:'Go to table cell',exact:true}).click();
  await expect(workspace.locator('output')).toHaveText('Saved document changed');
  await workspace.getByRole('button',{name:'Toggle preview',exact:true}).click();
  await expect(preview).toHaveCount(0);
  await page.evaluate(()=>{window.__documentReadAborted=false;window.__originalDocumentFetch=window.fetch;window.fetch=(input,init)=>{if(String(input).includes('/api/document?'))init?.signal?.addEventListener('abort',()=>window.__documentReadAborted=true);return window.__originalDocumentFetch(input,init);};});
  let requested; const started = new Promise(resolve=>requested=resolve);
  let release; const held = new Promise(resolve=>release=resolve);
  const slow = async route=>{requested();await held;await route.abort().catch(()=>{});};
  await page.route('**/api/document?path=*',slow);
  await workspace.getByRole('button',{name:'Toggle preview',exact:true}).click();await started;
  await workspace.getByRole('button',{name:'Toggle preview',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__documentReadAborted)).toBe(true);
  await page.evaluate(()=>{window.fetch=window.__originalDocumentFetch;});
  release();await page.unroute('**/api/document?path=*',slow);
  await expect(workspace.locator('output')).toHaveText('Loading');
  await workspace.getByRole('button',{name:'Toggle preview',exact:true}).click();
  await expect(preview).toContainText('Externally changed sample');
  await enterFullscreen.click();
  await titleAssistant.click();
  await expect(assistant).toBeVisible();
  await expect(preview).toContainText('Externally changed sample');
  await expect.poll(async () => {
    const view = await workspace.boundingBox(), panel = await assistant.boundingBox();
    return view.x + view.width - panel.x;
  }).toBe(0);
  const previewBounds = await preview.boundingBox();
  expect(previewBounds.x + previewBounds.width).toBeLessThanOrEqual((await assistant.boundingBox()).x);
  await titleAssistant.click();
  await exitFullscreen.click();
  await workspace.getByRole('button',{name:'Missing document',exact:true}).click();
  await expect(workspace.locator('output')).toHaveText('Failed');
  await expect(workspace.locator('.screen-document-view [role="alert"]')).toBeVisible();
  // The opened folders do not bound the view; the Host's roots still refuse the path (#2662).
  await workspace.getByRole('button',{name:'Outside folder',exact:true}).click();
  await expect(workspace.locator('output')).toHaveText('Failed');
  await expect(workspace.locator('.screen-document-view')).toContainText('outside the allowed folders');
  await expect(preview).toHaveCount(0);
  documentMode=false;revision++;
  await expect(workspace.getByRole('button',{name:'Load measurements',exact:true})).toBeVisible();


  if(screenshots) await page.screenshot({path:'tmp/screen-code-light.png',mask:[page.locator('.activity-bar-status'),page.locator('.sidebar-folder-header')]});
  await page.getByTestId('activity-bar').getByRole('button',{name:'Color mode: Light',exact:true}).click();await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await workspace.getByRole('button',{name:'Load measurements'}).click();await expect(workspace.locator('output')).toContainText('points');
  if(screenshots) await page.screenshot({path:'tmp/screen-code-dark.png',mask:[page.locator('.activity-bar-status'),page.locator('.sidebar-folder-header')]});
  // Keep the two interaction fixtures' held-request variables in separate scopes.
  {
  const inRoot=(...parts)=>[root,...parts].join(root.includes('\\')?'\\':'/');
  const childFolder=inRoot('fixture','output');
  const madeFolder=await page.request.post(page.url().split('/').slice(0,3).join('/')+'/api/folder',{headers:{Connection:'close',Origin:page.url().split('/').slice(0,3).join('/')},data:{parent:inRoot('fixture'),name:'output'}});expect(madeFolder.ok()).toBe(true);
  interactions=true;actionPath=inRoot('fixture','a.md');revision++;
  await expect(workspace.getByRole('button',{name:'Pick pdf',exact:true})).toBeVisible();
  const output=workspace.locator('output'), field=workspace.getByRole('textbox',{name:'Action path'});
  const dialog=page.getByRole('dialog');
  await command('>View full screen', 'View full screen');
  await workspace.getByRole('button',{name:'Pick pdf',exact:true}).click();
  await expect(dialog).toHaveAccessibleName('Choose PDF');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(fullscreen).toBeVisible();
  await command('>Exit full screen', 'Exit full screen');
  await workspace.getByRole('button',{name:'Pick pdf',exact:true}).click();
  await expect(dialog).toHaveAccessibleName('Choose PDF');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(output).toHaveText('null');
  await workspace.getByRole('button',{name:'Pick file',exact:true}).click();
  await expect(dialog).toHaveAccessibleName('Choose file');
  await expect(dialog.getByRole('option',{name:'README',exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'New folder',exact:true})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Up',exact:true}).click();
  const fixtureFolder = dialog.getByRole('option',{name:'fixture',exact:true});
  await expect(fixtureFolder).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Up',exact:true})).toBeDisabled();
  await dialog.getByRole('button',{name:'Edit path',exact:true}).click();
  const missingPath = inRoot('fixture','missing-picker-folder')+'/';
  const missingListing = /\/api\/folder-browse\?.*missing-picker-folder%2F&metadata=0&files=all$/;
  let releaseMissing;
  const heldMissing = new Promise(resolve => { releaseMissing = resolve; });
  await page.route(missingListing, async route => {
    await heldMissing;
    await route.fulfill({status:400,json:{error:'Fixture missing picker folder'}});
  }, {times:1});
  const measurements = dialog.getByRole('option',{name:'measurements.CSV',exact:true});
  try {
    const requested = page.waitForRequest(missingListing);
    await dialog.getByTestId('folder-path').fill(missingPath);
    await requested;
    await dialog.getByTestId('folder-path').fill(inRoot('fixture')+'/');
    await expect(measurements).toBeVisible();
    const answered = page.waitForResponse(missingListing);
    releaseMissing();
    const response = await answered;
    expect(response.status()).toBe(400);
    expect(await response.finished()).toBeNull();
  } finally {
    releaseMissing();
  }
  await expect(measurements).toBeVisible();
  await expect(dialog.getByRole('option',{name:'a.md',exact:true})).toBeVisible();
  await expect(dialog.getByRole('option',{name:'README',exact:true})).toBeVisible();
  await measurements.click();
  await dialog.getByTestId('folder-open').click();await expect(output).toHaveText(JSON.stringify({path:inRoot('fixture','measurements.CSV'),kind:'file'}));
  await workspace.getByRole('button',{name:'Host new file'}).click();
  const newFileForm = page.getByRole('dialog',{name:'New file',exact:true});
  await expect(newFileForm.getByTestId('new-file-directory')).toHaveAttribute('title', '');
  await newFileForm.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(output).toHaveText('null');
  await workspace.getByRole('button',{name:'Pick filtered',exact:true}).click();
  await dialog.getByRole('button',{name:'Edit path',exact:true}).click();
  await dialog.getByTestId('folder-path').fill(inRoot('fixture')+'/');
  await expect(dialog.getByRole('option',{name:'measurements.CSV',exact:true})).toBeVisible();
  await expect(dialog.getByRole('option',{name:'a.md',exact:true})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(output).toHaveText('null');
  await field.fill(root);await workspace.getByRole('button',{name:'Pick file initial',exact:true}).click();
  await expect(fixtureFolder).toBeVisible();
  await dialog.getByRole('button',{name:'Edit path',exact:true}).click();
  await dialog.getByTestId('folder-path').fill(root+'/../');
  await expect(dialog.getByRole('alert')).toContainText('outside the allowed folders');
  await expect(dialog.getByTestId('folder-open')).toBeDisabled();
  await dialog.getByTestId('folder-path').fill(root+'/');
  await fixtureFolder.dblclick();
  await measurements.dblclick();
  await expect(output).toHaveText(JSON.stringify({path:inRoot('fixture','measurements.CSV'),kind:'file'}));
  await page.route('**/api/folder-browse?*',route=>route.fulfill({status:503,json:{error:'Fixture selection read failed'}}),{times:1});
  await workspace.getByRole('button',{name:'Pick folder',exact:true}).click();
  await expect(dialog.getByRole('alert')).toHaveText('Fixture selection read failed');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(output).toHaveText('null');
  await workspace.getByRole('button',{name:'Pick pdf',exact:true}).click();
  await dialog.getByRole('button',{name:'Edit path',exact:true}).click();
  await dialog.getByTestId('folder-path').fill([root,'fixture'].join(root.includes('\\')?'\\':'/')+'/');
  await dialog.getByRole('option',{name:'reading.pdf',exact:true}).dblclick();await expect(output).toContainText('"kind":"pdf"');
  await workspace.getByRole('button',{name:'Pick document',exact:true}).click();
  await dialog.getByRole('button',{name:'Edit path',exact:true}).click();
  await dialog.getByTestId('folder-path').fill(actionPath);
  await expect(dialog.getByRole('option',{name:'a.md',exact:true})).toBeVisible();
  await dialog.getByTestId('folder-open').click();await expect(output).toContainText('"kind":"document"');
  await field.fill(actionPath);
  await workspace.getByRole('button',{name:'Open existing',exact:true}).click();
  await expect(page.getByRole('tab',{name:'a.md, Unsaved changes',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.locator('.tiptap:visible')).toContainText('unsaved-screen-fixture');
  await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
  await expect(output).toContainText('"status":"opened"');
  await field.fill(root+'/../outside.md');await workspace.getByRole('button',{name:'Open existing',exact:true}).click();await expect(output).toContainText('"status":"refused"');
  await workspace.getByRole('button',{name:'Pick initial',exact:true}).click();
  await expect(output).toContainText('absolute Host folder path');await expect(dialog).toHaveCount(0);
  await field.fill(root.slice(0, Math.max(root.lastIndexOf('/'), root.lastIndexOf('\\'))));
  await workspace.getByRole('button',{name:'Pick initial',exact:true}).click();
  await expect(dialog.getByRole('alert')).toContainText('outside the allowed folders');
  const newFolder=dialog.getByRole('button',{name:'New folder',exact:true});
  await expect(newFolder).toBeDisabled();
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(output).toHaveText('null');
  await field.fill(childFolder);
  await workspace.getByRole('button',{name:'Pick initial',exact:true}).click();await expect(dialog).toHaveAccessibleName('Choose folder');
  await expect(dialog.getByTestId('folder-open')).toBeEnabled();
  await expect(newFolder).toBeEnabled();
  for (const width of [1440,640]) {
    await page.setViewportSize({width,height:1000});
    await expect.poll(()=>dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1)).toBe(true);
    const box=await dialog.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);
    if(screenshots)await page.screenshot({path:'tmp/screen-pick-'+width+'.png',maskColor:await page.locator('.sidebar').evaluate(node=>getComputedStyle(node).backgroundColor),mask:[page.locator('.activity-bar-status'),page.locator('.sidebar-folder-header'),field,dialog.getByTestId('folder-path'),output]});
  }
  await dialog.getByTestId('folder-open').click();await expect(output).toContainText('"kind":"folder"');
  await page.setViewportSize({width:1440,height:1000});
  // Saving a new descendant uses the shared Host parent creation path.
  await field.fill(childFolder+'/new/nested');
  // A successful creation keeps its receipt when the subsequent document read fails.
  await page.route('**/api/document?path=*screen-child.md',route=>route.fulfill({status:403,json:{error:'Fixture opening refused'}}),{times:1});
  let creations=0;const countCreate=request=>{if(request.method()==='PUT'&&request.url().split('?')[0].endsWith('/api/document'))creations++;};page.on('request',countCreate);
  await workspace.getByRole('button',{name:'Save child',exact:true}).click();
  await expect(output).toContainText('"opening":{"status":"refused"');await expect(output).toContainText('"revision":');expect(creations).toBe(1);page.off('request',countCreate);
  await field.fill(inRoot('fixture','output','new','nested','screen-child.md'));await workspace.getByRole('button',{name:'Open existing',exact:true}).click();
  await expect(page.locator('.tiptap:visible')).toContainText('Created in a selected subfolder.');
  await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
  await page.locator('.sidebar').getByRole('button',{name:'More actions',exact:true}).first().click();
  await page.getByRole('menuitem',{name:'Close folder',exact:true}).click();
  await field.fill(inRoot('fixture'));
  await workspace.getByRole('button',{name:'Host document'}).click();
  await dialog.getByRole('option',{name:'a.md',exact:true}).dblclick();
  await expect(output).toHaveText(JSON.stringify({path:actionPath,kind:'document'}));
  await field.fill(JSON.parse(await output.textContent()).path);
  await workspace.getByRole('button',{name:'Open existing',exact:true}).click();
  await expect(page.getByRole('tab',{name:'a.md, Unsaved changes',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page.locator('.tiptap:visible')).toContainText('unsaved-screen-fixture');
  await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
  await field.fill('');
  await workspace.getByRole('button',{name:'Save child',exact:true}).click();
  await expect(output).toContainText('Choose a folder');
  await workspace.getByRole('button',{name:'Pick file',exact:true}).click();
  await dialog.locator('.folder-picker-place').first().click();
  await fixtureFolder.dblclick();
  await measurements.dblclick();
  await expect(output).toHaveText(JSON.stringify({path:inRoot('fixture','measurements.CSV'),kind:'file'}));
  await expect(page.getByTestId('sidebar').getByTestId('folder')).toHaveCount(0);
  await workspace.getByRole('button',{name:'Invalid scope'}).click();
  await expect(output).toHaveText('Error: Choose opened or host scope.');
  await workspace.getByRole('button',{name:'Host folder'}).click();
  await dialog.locator('.folder-picker-place').first().click();
  await dialog.getByRole('option',{name:'fixture',exact:true}).dblclick();
  await dialog.getByRole('option',{name:'output',exact:true}).click();
  await dialog.getByTestId('folder-open').click();
  await expect(output).toHaveText(JSON.stringify({path:childFolder,kind:'folder'}));
  await field.fill(JSON.parse(await output.textContent()).path);
  await workspace.getByRole('button',{name:'Save child',exact:true}).click();
  await expect(page.locator('.tiptap:visible')).toContainText('Created in a selected subfolder.');
  await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
  await expect(output).toContainText('"opening":{"status":"opened"');
  expect(JSON.parse(await output.textContent()).path).toBe(inRoot('fixture','output','screen-child.md'));
  await field.fill(inRoot('fixture'));
  await workspace.getByRole('button',{name:'Host CSV'}).click();
  await expect(measurements).toBeVisible();
  await expect(dialog.getByRole('option',{name:'README',exact:true})).toHaveCount(0);
  await measurements.dblclick();
  await expect(output).toHaveText(JSON.stringify({path:inRoot('fixture','measurements.CSV'),kind:'file'}));
  await field.fill(JSON.parse(await output.textContent()).path);
  await workspace.getByRole('button',{name:'Open existing',exact:true}).click();
  await expect(output).toContainText('"status":"refused"');
  await expect(output).toContainText('.md');
  await openPath(page,actionPath);await page.getByTestId('activity-bar').getByRole('button',{name:'Measurements',exact:true}).click();
  await workspace.getByRole('button',{name:'Pick folder',exact:true}).click();await expect(dialog).toBeVisible();
  revision++;await expect(dialog).toHaveCount(0);await expect(output).toHaveText('Ready');
  let held;let releaseRead;const readReleased=new Promise(resolve=>{releaseRead=resolve;});
  await page.evaluate(()=>{const previous=window.fetch;window.__pickerAborted=false;window.fetch=(url,options)=>{
    if(String(url).includes('/api/folder-browse'))options?.signal?.addEventListener('abort',()=>{window.__pickerAborted=true;},{once:true});return previous(url,options);
  };});
  await page.route('**/api/folder-browse?*',async route=>{held=route;await readReleased;await route.fulfill({json:{path:root,crumbs:[],entries:[]}});},{times:1});
  await workspace.getByRole('button',{name:'Pick folder',exact:true}).click();await expect(dialog).toBeVisible();
  await expect.poll(()=>Boolean(held)).toBe(true);
  enabled=false;await expect(dialog).toHaveCount(0);await expect(workspace.getByText('Unavailable',{exact:true})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>window.__pickerAborted)).toBe(true);releaseRead();
  enabled=true;interactions=false;revision++;await expect(workspace.getByRole('button',{name:'Load measurements'})).toBeVisible();
  }
  await workspace.getByRole('button',{name:'Clear measurements',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Clear measurements?'})).toBeVisible();
  revision++; await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>window.__confirmationAborted)).toBe('AbortError');
  crash=true;revision++;
  await expect(workspace).toContainText('Fixture screen failure');
  enabled=false; await expect(workspace.getByText('Unavailable',{exact:true})).toBeVisible();
  enabled=true;crash=false;revision++;await expect(workspace.getByRole('button',{name:'Load measurements'})).toBeVisible();
  cleanup=true;revision++;await expect(workspace.locator('output[data-revision]')).toHaveAttribute('data-revision',String(revision));
  enabled=false;await expect(workspace).toContainText('Fixture cleanup failure');
  enabled=true;cleanup=false;revision++;await expect(workspace.getByRole('button',{name:'Load measurements'})).toBeVisible();
  cleanup=true;revision++;await expect(workspace.locator('output[data-revision]')).toHaveAttribute('data-revision',String(revision));
  revision++;await expect(workspace).toContainText('Fixture cleanup failure');
  cleanup=false;revision++;await expect(workspace.getByRole('button',{name:'Load measurements'})).toBeVisible();
  cleanup=true;revision++;await expect(workspace.locator('output[data-revision]')).toHaveAttribute('data-revision',String(revision));
  await page.getByRole('button',{name:'Close Measurements',exact:true}).click();

  await page.getByRole('tab',{name:'a.md, Unsaved changes',exact:true}).click();await expect(page.locator('.tiptap:visible')).toContainText('unsaved-screen-fixture');await page.locator('.tiptap:visible').click();await page.keyboard.insertText(' still editable');await expect(page.locator('.tiptap:visible')).toContainText('still editable');
  return {sampleBlocks:saved.document.blocks.length,viewLoadMs,initialHighlightMs,afterImageMs,normalNavigationMs,includesRevisionPolling:true,feedbackGeometry};
}
