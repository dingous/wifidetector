// Reproduce browser decisions using the actual published scores, including
// null windows and housekeeping frames. Never synthesize a missing score.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { TemporalMotionFilter } from '../../ui/components/temporal-motion-view.js';
const results=[];
for (const argument of process.argv.slice(2)) {
  const index=argument.indexOf('=');
  const label=argument.slice(0,index),path=argument.slice(index+1);
  if(index<1 || !['still','walking'].includes(label)) throw Error('expected still|walking=recording.jsonl');
  const filter=new TemporalMotionFilter();
  let start=null,last=null,lastTime=null,frames=0;
  const states={},seconds={},events=[],grids=[];
  let grid=null;
  for await (const line of createInterface({input:createReadStream(path),crlfDelay:Infinity})) {
    if(line.length>2_000_000)throw Error('oversized frame');
    const data=JSON.parse(line);
    if(data.type==='edge_vitals')continue;
    if(data.source!=='esp32'||data._simulated===true)throw Error('real ESP32 recording required');
    if(!Number.isFinite(data.timestamp))throw Error('timestamp required');
    const time=data.timestamp;
    start ??= time;
    if(lastTime!==null && time<lastTime)throw Error('nonmonotonic recording');
    if(lastTime!==null)seconds[last]=(seconds[last]||0)+time-lastTime;
    const node=data.nodes?.find(n=>n.node_id===1);
    if(node?.subcarrier_count>0 && node.subcarrier_count!==grid) {
      grid=node.subcarrier_count;grids.push({elapsed_s:time-start,subcarriers:grid});
    }
    const view=filter.update(data);
    frames++;states[view.state]=(states[view.state]||0)+1;
    if(view.state!==last)events.push({elapsed_s:time-start,state:view.state});
    last=view.state;lastTime=time;
  }
  results.push({label,frames,states,seconds,events,grids});
}
if(!results.length)throw Error('provide labelled real recording paths');
console.log(JSON.stringify({evidence:'MEASURED_REPLAY',limitation:'Same captured sessions; operator labels are not frame-level stop timestamps. Missing measurements stay unavailable.',results},null,2));
