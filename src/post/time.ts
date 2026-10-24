export function localTime(seconds:number){
  const date=new Date(seconds*1000),part=(n:number)=>String(n).padStart(2,'0');
  return `${date.getFullYear()}-${part(date.getMonth()+1)}-${part(date.getDate())} ${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}
