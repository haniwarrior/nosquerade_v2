/** Start once after positive evidence. Never extend the hard deadline or infer absence. */
export function responseGrace(finish:()=>void,ms=1200){
  let timer:ReturnType<typeof setTimeout>|undefined;
  return {
    start(){timer??=setTimeout(finish,ms);},
    cancel(){clearTimeout(timer);},
  };
}
