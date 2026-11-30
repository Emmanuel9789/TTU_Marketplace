(() => {
  const PROFILE_KEY='ttuMarketplaceProfile', LISTINGS_KEY='ttuMarketplaceListings', SAVED_KEY='ttuMarketplaceSaved', SETTINGS_KEY='ttuMarketplaceSettings';
  const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback));}catch(_){return fallback;}};
  const write=(key,value)=>localStorage.setItem(key,JSON.stringify(value));
  const profile=()=>read(PROFILE_KEY,{id:'local-user',name:'',photo:''});
  const listings=()=>{const v=read(LISTINGS_KEY,[]);return Array.isArray(v)?v:[];};
  const initials=name=>{const p=String(name||'').trim().split(/\s+/).filter(Boolean);return p.length>1?(p[0][0]+p[p.length-1][0]).toUpperCase():(p[0]||'TS').slice(0,2).toUpperCase();};
  const form=document.querySelector('#profile-form');
  if(form){
    (async () => {
      const message=document.querySelector('#profile-message');
      const preview=document.querySelector('#profile-photo-preview');
      const showPhoto=src=>{preview.replaceChildren();if(src){const img=document.createElement('img');img.src=src;img.alt='Profile picture preview';preview.append(img);}else preview.textContent=initials(p.name);};
      const updateSummary=()=>{document.querySelector('#profile-display-name').textContent=p.name||'Your name';document.querySelector('#profile-display-username').textContent=p.username?'@'+p.username:'Add a username';document.querySelector('#profile-display-bio').textContent=p.bio||'Add a short introduction about yourself.';};
      let p={id:'',name:'',username:'',major:'',graduationYear:'',bio:'',photo:''};
      form.addEventListener('submit', e => e.preventDefault());
      const saveButton = form.querySelector('button[type=submit]');
      const removeButton = document.querySelector('#remove-profile-photo');
      saveButton.disabled = removeButton.disabled = true;
      try {
        const [{ requireCognitoSession }, { apiGetProtected, apiPutProtected, apiPostProtected, apiDeleteProtected }] = await Promise.all([
          import('./cognito-auth.js'), import('./api.js')
        ]);
        const token=await requireCognitoSession();
        const result=await apiGetProtected('/profile',token);
        p={...p,...(result.profile||result)};
        p.id=result.user_id||p.user_id||'';
        ['name','username','major','graduationYear','bio'].forEach(k=>{if(form.elements[k])form.elements[k].value=p[k]||'';});
        showPhoto(p.photo);
        updateSummary();
        sessionStorage.setItem(PROFILE_KEY,JSON.stringify(p)); // Local display cache only; DynamoDB remains authoritative.
        window.dispatchEvent(new CustomEvent('marketplace:profile', {detail:p}));
        form.addEventListener('submit',async e=>{
          e.preventDefault();
          const name=form.elements.name.value.trim();
          if(!name){message.textContent='Please enter your name.';return;}
          const submit=form.querySelector('button[type="submit"]');
          const remove=document.querySelector('#remove-profile-photo');
          submit.disabled=remove.disabled=true;
          message.textContent='Saving profile…';
          try {
            const next={name,username:form.elements.username.value.trim().replace(/^@/,''),major:form.elements.major.value.trim(),graduationYear:form.elements.graduationYear.value.trim(),bio:form.elements.bio.value.trim()};
            const token=await requireCognitoSession();
            const file=form.elements.photo.files[0];
            if(file){
              if(!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.');
              const bitmap=await createImageBitmap(file);
              const canvas=document.createElement('canvas');
              const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));
              canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
              const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
              let blob;
              for(const quality of [0.85,0.7,0.55,0.4]){
                blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
                if(blob && blob.size<=153600)break;
              }
              if(!blob || blob.size>153600)throw new Error('Choose a smaller image.');
              const upload=await apiPostProtected('/profile/photo-upload-url',{contentType:'image/jpeg'},token);
              const data=new FormData();Object.entries(upload.fields).forEach(([k,v])=>data.append(k,v));data.append('file',blob,'profile.jpg');
              const sent=await fetch(upload.uploadUrl,{method:'POST',body:data});
              if(!sent.ok)throw new Error('Photo upload failed.');
              next.photoKey=upload.photoKey;
            }
            const updated=await apiPutProtected('/profile',next,token);
            p={...p,...(updated.profile||updated)};
            form.elements.photo.value='';sessionStorage.setItem(PROFILE_KEY,JSON.stringify(p));showPhoto(p.photo);updateSummary();
            message.textContent='Your profile has been saved.';
            window.dispatchEvent(new CustomEvent('marketplace:profile',{detail:p}));
          }catch(error){message.textContent=error.message||'Could not save your profile.';}
          finally{submit.disabled=remove.disabled=false;}
        });
        document.querySelector('#remove-profile-photo').addEventListener('click',async()=>{
          const submit=form.querySelector('button[type="submit"]');const remove=document.querySelector('#remove-profile-photo');
          submit.disabled=remove.disabled=true;
          try{
            const updated=await apiDeleteProtected('/profile/photo',await requireCognitoSession());
            p={...p,...updated};form.elements.photo.value='';sessionStorage.setItem(PROFILE_KEY,JSON.stringify(p));showPhoto('');
            message.textContent='Profile picture removed.';window.dispatchEvent(new CustomEvent('marketplace:profile',{detail:p}));
          }catch(error){message.textContent=error.message||'Could not remove the profile picture.';}
          finally{submit.disabled=remove.disabled=false;}
        });
        saveButton.disabled = removeButton.disabled = false;
        void (async()=>{
        const activeCount=document.querySelector('#profile-active-count');
        const soldCount=document.querySelector('#profile-sold-count');
        activeCount.textContent=soldCount.textContent='…';
        try {
          const stats=await apiGetProtected('/my-listings/stats',token);
          activeCount.textContent=stats.activeCount;
          soldCount.textContent=stats.soldCount;
        } catch(error) {
          activeCount.textContent=soldCount.textContent='—';
          activeCount.title=soldCount.title='Unable to load listing statistics';
        }
        const savedCount=document.querySelector('#profile-saved-count');
        savedCount.textContent='…';
        try { const {savedAll}=await import('./saved-api.js'); savedCount.textContent=(await savedAll()).length; }
        catch(error){savedCount.textContent='—';savedCount.title='Unable to load saved items';}

        })();
      } catch(error) {
        message.textContent='Could not load your profile. Refresh this page to try again.';
        console.warn('Profile initialization failed',error.status);
      }
    })();
  }
  const settingsPage=document.querySelector('#settings-email');
  if(settingsPage){settingsPage.textContent=sessionStorage.getItem('ttuMarketplaceEmail')||'No signed-in email found';document.querySelector('#password-action').addEventListener('click',()=>{document.querySelector('#password-notice').hidden=false;});
    const prefs=read(SETTINGS_KEY,{showEducation:false,showBio:true,notifications:{messages:true,listings:true,saved:true,announcements:true}});
    document.querySelector('#show-education').checked=!!prefs.showEducation;document.querySelector('#show-bio').checked=prefs.showBio!==false;
    document.querySelectorAll('[data-pref]:not([data-pref=messages])').forEach(input=>input.checked=prefs.notifications?.[input.dataset.pref]!==false);
    const savePrefs=()=>{prefs.showEducation=document.querySelector('#show-education').checked;prefs.showBio=document.querySelector('#show-bio').checked;prefs.notifications={};document.querySelectorAll('[data-pref]:not([data-pref=messages])').forEach(i=>prefs.notifications[i.dataset.pref]=i.checked);write(SETTINGS_KEY,prefs);document.querySelector('#settings-message').textContent='Preferences saved on this device.';};
    document.querySelectorAll('#show-education,#show-bio').forEach(i=>i.addEventListener('change',savePrefs));
  }
  const helpSearch=document.querySelector('#help-search');
  if(helpSearch){const items=[...document.querySelectorAll('.faq-item')];helpSearch.addEventListener('input',()=>{const q=helpSearch.value.toLowerCase().trim();let count=0;items.forEach(item=>{const match=!q||item.textContent.toLowerCase().includes(q);item.hidden=!match;if(match)count++;});document.querySelector('#help-search-count').textContent=q?`${count} matching help topic${count===1?'':'s'}.`:'Browse the questions below.';});
    document.querySelector('#support-form').addEventListener('submit',e=>{e.preventDefault();const f=e.currentTarget;document.querySelector('#support-message').textContent=`Your ${f.elements.topic.value} support request is ready to review, but has not been sent. Support submission will be connected with the backend.`;});
  }
  const report=document.querySelector('#report-form');
  if(report){const reasons={listing:['Suspicious or scam listing','Misleading description or price','Prohibited item','Inappropriate photos or content','Duplicate listing','Other listing concern'],user:['Harassment or threatening behavior','Attempted scam or suspicious payment request','Fake or misleading profile','Other user concern'],technical:['Page is not loading','Problem creating or editing a listing','Photo upload problem','Search or saved items problem','Other technical issue']};
    const type=document.querySelector('#report-type'),reason=document.querySelector('#report-reason');type.addEventListener('change',()=>{reason.replaceChildren(new Option('Choose a reason',''));(reasons[type.value]||[]).forEach(x=>reason.add(new Option(x,x)));document.querySelector('#related-field').hidden=type.value==='technical';});
    report.addEventListener('submit',e=>{e.preventDefault();const f=e.currentTarget;const file=f.elements.screenshot.files[0];if(file&&(!file.type.startsWith('image/')||file.size>3*1024*1024)){document.querySelector('#report-message').textContent='Choose an image smaller than 3 MB.';return;}const box=document.querySelector('#report-preview');box.hidden=false;box.replaceChildren();const h=document.createElement('h2');h.textContent='Report preview';const p=document.createElement('p');p.textContent=`Type: ${f.elements.reportType.value} · Reason: ${f.elements.reason.value}`;const d=document.createElement('p');d.textContent=f.elements.details.value;const r=document.createElement('p');r.textContent=f.elements.related.value?`Related: ${f.elements.related.value}`:'No related listing or user added.';const note=document.createElement('p');note.className='muted';note.textContent='This is only a preview. Nothing has been submitted or sent.';box.append(h,p,d,r,note);document.querySelector('#report-message').textContent='Review the details below. The report has not been sent.';});
  }
})();
