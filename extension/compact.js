function help(el,title){if(!el)return;const d=document.createElement('details');d.className='compact-help';const s=document.createElement('summary');s.textContent=title;el.before(d);d.append(s,el)}
for(const id of ['customer','batch']){const policy=document.getElementById(id+'-policy');const check=document.getElementById(id+'-aplus');const badge=document.createElement('span');badge.className='compact-policy';const render=()=>{badge.innerHTML=check.checked?'<span class="green">А+ 5%</span>':'<span class="yellow">● 15%</span><span class="green">● 25%</span>'};check.closest('label').after(badge);render();check.addEventListener('change',render);help(policy,'Правила маржи')}
for(const id of ['target','batch-target']){const field=document.getElementById(id).closest('.field');field.classList.add('compact-target');const note=field.querySelector('.muted');if(note)help(note,'Пороги и бренды')}
for(const id of ['drop','batch-drop'])document.getElementById(id).querySelector('strong').textContent='Загрузить Excel';
for(const id of ['sku-field','discount-field'])help(document.querySelector('#'+id+' .muted'),'Правила расчёта');
help(document.querySelector('#calculator > .notice'),'Формат Excel и правила');
help(document.querySelector('#calculator > .check'),'Округление цены');
help(document.querySelector('#batch > .muted'),'Ограничения пакета');
help(document.querySelector('#history-details > p'),'Условия хранения');
for(const [id,label] of Object.entries({calc:'Рассчитать',template:'Шаблон Excel',download:'Скачать Excel',copy:'Копировать Excel','batch-download':'Скачать Excel','batch-copy':'Копировать пакет'}))document.getElementById(id).textContent=label;
for(const id of ['auto-download','auto-approve','batch-auto-download','batch-auto-approve']){const input=document.getElementById(id),label=input.closest('label');for(const n of [...label.childNodes])if(n.nodeType===3)n.remove();label.append(id.includes('download')?' Авто Excel':' Авто предупреждения');}
const root=document.getElementById('km').shadowRoot;if(root){const rows=root.getElementById('rows');const labels=['','Кол-во','Цена, ₽','Мин. цена, ₽','Новая цена, ₽','Маржа','Скидка, ₽','Фиксация'];const decorate=()=>{for(const tr of rows.querySelectorAll('tr'))[...tr.cells].forEach((td,i)=>td.dataset.label=labels[i]||'')};new MutationObserver(decorate).observe(rows,{childList:true,subtree:true});decorate();}
