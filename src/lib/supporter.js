// Supporter target defaults 50 help + 3 learn; owner can change via
// /setup value supporter-help / supporter-learn (passed in as target).
export const SUPPORTER_TARGET={helpMessages:50,learnPosts:3};
export function supporterProgress(rec={},target=SUPPORTER_TARGET){
  const help=rec.helpMessages||0, learn=rec.learnPosts||0;
  return{help,learn,helpTarget:target.helpMessages,learnTarget:target.learnPosts,
    done:help>=target.helpMessages&&learn>=target.learnPosts};
}
export function bumpSupporter(rec,kind,target=SUPPORTER_TARGET){
  const before=supporterProgress(rec,target).done;
  if(kind==='help') rec.helpMessages=(rec.helpMessages||0)+1;
  if(kind==='learn') rec.learnPosts=(rec.learnPosts||0)+1;
  const after=supporterProgress(rec,target);
  return{...after,justCompleted:!before&&after.done};
}
