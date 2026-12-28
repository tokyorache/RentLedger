import {state} from '../store.js?v=13';
import {buildDashboardModel} from './dashboard-model.js?v=4';
import {renderGraphiteHome} from './home.js?v=6';

export function renderDashboard(){
 const mode=document.getElementById('globalPeriod')?.value||'30d';
 const model=buildDashboardModel(state.sessions,state.finance,mode);
 renderGraphiteHome(model);
}
