// Pantallas secundarias: conservan los controles y sus valores al ir y volver.
export function subpages(host, groups, homeLabel){
  const home=document.createElement('div'), menu=document.createElement('nav');
  menu.className='entry-menu';menu.setAttribute('aria-label','Más opciones');
  const pages=[];
  for(const group of groups){
    const page=document.createElement('section');page.hidden=true;page.dataset.entryPage=group.id;
    const back=document.createElement('button');back.type='button';back.className='btn-link entry-back';back.textContent='‹ '+homeLabel;
    const title=document.createElement('h3');title.textContent=group.label;title.tabIndex=-1;
    page.append(back,title);
    group.nodes.filter(Boolean).forEach(node=>page.appendChild(node));
    const button=document.createElement('button');button.type='button';button.className='entry-menu-link';button.dataset.openPage=group.id;
    button.textContent=group.label+' ›';menu.appendChild(button);
    pages.push({id:group.id,page,title,button});
    button.onclick=()=>show(group.id);back.onclick=()=>{show();button.focus();};
  }
  while(host.firstChild)home.appendChild(host.firstChild);
  home.appendChild(menu);host.append(home,...pages.map(p=>p.page));
  function show(id){
    home.hidden=!!id;
    pages.forEach(p=>p.page.hidden=p.id!==id);
    if(id){const p=pages.find(p=>p.id===id);p?.title.focus();}
  }
  host.showEntryPage=show;
  return show;
}

// El detalle ya está en otra pantalla; no hace falta desplegarlo otra vez.
export function flattenDetails(host){
  host.querySelectorAll('details').forEach(details=>{
    const section=document.createElement('section');section.className=details.className;section.id=details.id;
    const summary=details.querySelector(':scope > summary');
    if(summary){const heading=document.createElement('h4');heading.textContent=summary.textContent;summary.replaceWith(heading);}
    section.append(...details.childNodes);details.replaceWith(section);
  });
}

export function revealField(input){
  const pages=[];
  for(let node=input.parentElement;node;node=node.parentElement){
    if(node.dataset.entryPage)pages.unshift(node);
  }
  pages.forEach(page=>page.parentElement.showEntryPage?.(page.dataset.entryPage));
}
