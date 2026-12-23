import 'fake-indexeddb/auto';
import {beforeEach,it,expect,vi} from 'vitest';
import '../../src/app/screens/subject';import '../../src/app/screens/questions';import '../../src/app/screens/cup';import '../../src/app/screens/upload';import '../../src/app/screens/subject';
import '../../src/app/screens/questions';
import '../../src/app/screens/formMake';
import '../../src/app/screens/pairs';
import '../../src/app/screens/toneCheck';
import {mountShell,show} from '../../src/app/router';
import {emptyState,replaceState,clearAll,update,state,hasAnyWork} from '../../src/app/store';
import {jobFrom} from '../../src/app/screens/subject.logic';import {PAST_TEMPLATES,templateOf} from '../../src/forms/templates';
import {newPlay} from '../../src/app/screens/cup.logic';
const q=(s:string)=>document.querySelector(s) as HTMLElement;
function form(){const f=jobFrom(templateOf('과학')!);update((_w,s)=>{s.forms=[f];s.formId=f.id});return f}
beforeEach(async()=>{await clearAll();replaceState(emptyState());document.body.innerHTML='<div id="app"></div>';mountShell(q('#app'))});
it('제목·안내는 입력 즉시 저장·미리보기 반영되고 빈 제목은 모든 설문 만들기 진입을 막음',()=>{
 const f=form();show('questions');const title=q('[data-meta="title"]') as HTMLInputElement;title.value='새 설문';title.dispatchEvent(new Event('input',{bubbles:true}));
 expect(f.template.title).toBe('새 설문');expect(q('#qe-pv').textContent).toContain('새 설문');
 const intro=q('[data-meta="intro"]') as HTMLTextAreaElement;intro.value='활동을 떠올려 주세요';intro.dispatchEvent(new Event('input',{bubbles:true}));expect(f.template.intro).toBe(intro.value);
 title.value='';title.dispatchEvent(new Event('input',{bubbles:true}));expect((q('[data-nav="next"]') as HTMLButtonElement).disabled).toBe(true);expect((q('#steps [data-go="formMake"]') as HTMLButtonElement).disabled).toBe(true);
});
it('이미 게시한 설문은 수정 없이 사본을 만들어 고침',()=>{
 const f=form();f.made={formId:'made',editUrl:'https://example.invalid/edit',shareUrl:'https://example.invalid/view',at:'2026-12-21'};const original=structuredClone(f);
 show('questions');expect(q('[data-meta="title"]')).toBeNull();q('[data-copy]').click();
 const copy=state().forms![0]!;expect(copy.id).not.toBe(f.id);expect(copy.made).toBeUndefined();expect(copy.template).toEqual(f.template);expect(f).toEqual(original);
 const title=q('[data-meta="title"]') as HTMLInputElement;title.value='사본';title.dispatchEvent(new Event('input',{bubbles:true}));expect(f.template.title).toBe(original.template.title);
});
it('고치던 설문은 두 번 눌러 지우고 게시한 설문은 남음',()=>{
 const f=form();const made=jobFrom(f.template);made.made={formId:'made',editUrl:'',shareUrl:'',at:''};state().forms!.push(made);show('subject');
 q('[data-delete]').click();expect(state().forms).toHaveLength(2);q('[data-delete]').click();expect(state().forms).toEqual([made]);expect(state().formId).toBeNull();
});
it('빈 도움말은 숨기고 보기 삭제 뒤 가까운 보기로 초점을 유지',()=>{
 const f=form();f.template.items[0]!.choice=structuredClone(PAST_TEMPLATES.find(x=>x.subject==='과학')!.items[0]!.choice);delete f.template.items[0]!.teacherHint;delete f.template.items[0]!.example;show('questions');
 const card=q('.qe-card');expect(card.querySelector('.qe-hint')).toBeNull();expect(card.querySelector('.qe-ex')).toBeNull();q('[data-rmo="0:1"]').click();expect((document.activeElement as HTMLElement).dataset.f).toBe('0.o1');
});
it('옛 대진은 보기만 해서는 바뀌지 않으며 끌기 위치를 표시하고 취소하면 유지',()=>{
 const f=form();update(w=>{w.survey={fileName:'x',title:'과학',table:{sheetName:'s',sheetNames:[],headers:[],rows:[]},detected:{columns:[],questions:[],students:[],missingIdentity:false},useQuestions:[1],common:false,firstSemester:''};const candidates=[{name:'탐구',core:'',example:''},{name:'분석',core:'',example:''}];w.cup={candidates,play:newPlay(2,candidates),order:null}});
 const before=JSON.stringify(state().works.subj.cup);show('cup');expect(JSON.stringify(state().works.subj.cup)).toBe(before);
 const rows=[...document.querySelectorAll<HTMLElement>('.rk-row')];rows.forEach((el,i)=>vi.spyOn(el,'getBoundingClientRect').mockReturnValue({top:i*80,bottom:i*80+60,height:60} as DOMRect));
 const handle=q('[data-handle]');handle.dispatchEvent(new MouseEvent('pointerdown',{bubbles:true,clientY:20}));handle.dispatchEvent(new MouseEvent('pointermove',{bubbles:true,clientY:100}));expect(q('.rk-drop-line')).not.toBeNull();handle.dispatchEvent(new MouseEvent('pointercancel'));expect(q('.rk-drop-line')).toBeNull();expect(JSON.stringify(state().works.subj.cup)).toBe(before);expect(hasAnyWork()).toBe(true);expect(f.id).toBe(state().formId);
});
import {renderFormMake} from '../../src/app/screens/formMake';
import {saveNow,loadSaved,exportJson,importJson} from '../../src/app/store';
it('설문 만들기에서 문항을 다시 고치고 게시 주소를 저장·불러와도 유지하며 응답은 Forms에 보내지 않음',async()=>{
 const f=form();show('formMake');q('#fm-back').click();expect(state().screen).toBe('questions');q('#todo [data-nav="next"]').click();expect(state().screen).toBe('formMake');
 update(w=>{w.survey={fileName:'response',title:'과학',table:{sheetName:'s',sheetNames:[],headers:[],rows:[]},detected:{columns:[],questions:[],students:[{row:0,name:'학생가',studentId:'10101',answers:{1:'fictional-response-marker'}}],missingIdentity:false},useQuestions:[1],common:false,firstSemester:''}});
 const bodies:string[]=[];
 renderFormMake(q('#screen'),{page:{protocol:'https:',hostname:'example.invalid',origin:'https://example.invalid',pathname:'/',redirectUri:'',clientIdPresent:true,connectSrc:['https://forms.googleapis.com']},requestToken:async()=>({accessToken:'fictional-token'}),fetchImpl:async(url,init)=>{bodies.push(init?.body??'');return {ok:true,status:200,json:async()=>url.includes('?unpublished=true')?{formId:'saved-form',responderUri:'https://example.invalid/share'}:{},text:async()=>''}}});
 q('#fm-create').click();await vi.waitFor(()=>expect(f.made?.formId).toBe('saved-form'));
 expect(bodies).toHaveLength(3);expect(bodies.join()).not.toContain('fictional-response-marker');expect(bodies.join()).not.toContain('10101');
 const made=structuredClone(f.made);await saveNow();replaceState(emptyState());await loadSaved();expect(state().forms![0]!.made).toEqual(made);
 const data=exportJson();replaceState(emptyState());importJson(data);expect(state().forms![0]!.made).toEqual(made);
});
it('만든 뒤 사본에서 문항을 고치고 설문 만들기로 돌아가도, 저장하고 다시 열어도 만든 설문 주소가 남아 다시 볼 수 있음',async()=>{
 const f=form();f.made={formId:'made',editUrl:'https://example.invalid/edit',shareUrl:'https://example.invalid/view',at:'2026-12-21'};const made=structuredClone(f.made);
 show('formMake');expect((document.body.innerHTML)).toContain(made.shareUrl);q('#fm-back').click();expect(state().screen).toBe('questions');
 q('[data-copy]').click();const title=q('[data-meta="title"]') as HTMLInputElement;title.value='고친 사본';title.dispatchEvent(new Event('input',{bubbles:true}));
 q('#todo [data-nav="next"]').click();expect(state().screen).toBe('formMake');expect(q('#screen').innerHTML).not.toContain(made.shareUrl);
 await saveNow();replaceState(emptyState());await loadSaved();
 expect(state().forms!.find(x=>x.id===f.id)!.made).toEqual(made);expect(state().forms!.find(x=>x.template.title==='고친 사본')!.made).toBeUndefined();
 show('subject');q('[data-form-made="'+f.id+'"]').click();expect(state().screen).toBe('formMake');expect(q('#screen').innerHTML).toContain(made.shareUrl);
});
