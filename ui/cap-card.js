let d = null;
$('#x').innerHTML = IC.x; $('#ok').innerHTML = IC.check;
api.on('cap:card', (o) => { d = o; $('#th').src = o.img; $('#nm').textContent = (o.copied ? 'Kopyalandı · ' : 'Kaydedildi · ') + o.dir; $('#nm').title = o.file; });
const edit = () => d && api.invoke('cap:edit', d.id);
$('#im').addEventListener('dragstart', (e) => { e.preventDefault(); if (d) api.drag([d.file]); });
$('#im').onclick = edit; $('#ed').onclick = edit;
$('#rv').onclick = () => d && api.invoke('cap:reveal', d.id);
$('#fd').onclick = () => d && api.invoke('cap:folder', d.id);
$('#x').onclick = () => api.invoke('cap:close');
const card = $('#card');
card.addEventListener('mouseenter', () => api.invoke('cap:hover', true)); // üstündeyken kapanmaz
card.addEventListener('mouseleave', () => api.invoke('cap:hover', false));
