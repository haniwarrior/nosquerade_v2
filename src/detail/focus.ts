const capture={capture:true};
const cleanups=new WeakMap<HTMLElement,()=>void>();
/** Safari may inherit :focus-visible from the dialog's programmatically focused close button. */
export function focusForInput(opener:HTMLElement,keyboard:boolean){
  cleanups.get(opener)?.();
  if(!keyboard){
    opener.dataset.userFocus='pointer';
    const clear=()=>{delete opener.dataset.userFocus;opener.removeEventListener('keydown',key,capture);opener.removeEventListener('blur',clear);cleanups.delete(opener);};
    const key=(event:KeyboardEvent)=>{if(!['Shift','Control','Alt','Meta'].includes(event.key))clear();};
    opener.addEventListener('keydown',key,capture);opener.addEventListener('blur',clear);cleanups.set(opener,clear);
  }
  opener.focus({preventScroll:true});
}
/** Track input only while this dialog is mounted, without changing global button behavior. */
export function modalFocusInput(element:EventTarget,initialKeyboard:boolean){
  let keyboard=initialKeyboard;
  const pointer=()=>{keyboard=false;},key=(event:Event)=>{if(!['Shift','Control','Alt','Meta'].includes((event as KeyboardEvent).key))keyboard=true;};
  element.addEventListener('pointerdown',pointer,capture);element.addEventListener('keydown',key,capture);
  return {keyboard:()=>keyboard,dispose:()=>{element.removeEventListener('pointerdown',pointer,capture);element.removeEventListener('keydown',key,capture);}};
}

let keyboard=true,users=0;
const pointer=()=>{keyboard=false;},key=(event:KeyboardEvent)=>{if(!['Shift','Control','Alt','Meta'].includes(event.key))keyboard=true;};
export const currentKeyboard=()=>keyboard;
export function trackModalInput(){
 if(users++===0){document.addEventListener('pointerdown',pointer,capture);document.addEventListener('keydown',key,capture);}
 return ()=>{if(--users===0){document.removeEventListener('pointerdown',pointer,capture);document.removeEventListener('keydown',key,capture);}};
}
