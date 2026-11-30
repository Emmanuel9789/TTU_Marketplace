const params=new URLSearchParams(location.search);
if(document.getElementById('seller-profile')&&params.get('id')){
  const a=document.createElement('a');a.className='secondary-action';a.textContent='Report this student';a.href='report-problem.html?user='+encodeURIComponent(params.get('id'));document.getElementById('seller-profile').after(a);
}
const chat=document.getElementById('active-chat');
if(chat){const b=document.createElement('button');b.type='button';b.className='secondary-action';b.textContent='Report conversation';b.onclick=()=>{const id=document.querySelector('#conversation-items .selected[data-id]')?.dataset.id;if(id)location.href='report-problem.html?conversation='+encodeURIComponent(id);};chat.prepend(b);}
