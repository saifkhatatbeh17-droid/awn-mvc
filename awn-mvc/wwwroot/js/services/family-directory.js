/* Shared demo enrollment relationships. Financial data is deliberately kept elsewhere. */
window.AwnFamilyDirectory = (() => {
  const students = Object.freeze([
    {id:'student',name:'عمر خالد بني صخر',classId:'a',className:'العاشر الأساسي — شعبة (أ)',guardians:['parent']},
    {id:'student-2',name:'أحمد إبراهيم العبادي',classId:'a',className:'العاشر الأساسي — شعبة (أ)',guardians:['parent-2']},
    {id:'student-3',name:'سارة خالد بني صخر',classId:'b',className:'العاشر الأساسي — شعبة (ب)',guardians:['parent']},
  ].map(student=>Object.freeze({...student,guardians:Object.freeze(student.guardians)})));
  function children(user=AwnSession.current()) {return user?.role==='parent'?students.filter(student=>student.guardians.includes(user.username)).map(({id,name,classId,className})=>({id,name,classId,className})):[];}
  function current() {
    if(!AwnDemo.enabled())return null;
    const own=children(),id=AwnDemo.read('awn_family_child_'+AwnSession.current()?.username);
    return own.find(child=>child.id===id)||own[0]||null;
  }
  function select(id) {
    AwnDemo.assertEnabled();const child=children().find(child=>child.id===id);if(!child)throw new Error('هذا الطالب غير مرتبط بحساب الأسرة.');
    AwnDemo.write('awn_family_child_'+AwnSession.current().username,id);
    window.dispatchEvent(new CustomEvent('awn:family-child',{detail:{childId:id}}));return child;
  }
  return Object.freeze({students,children,current,select});
})();
