// Draws the demo's process as the design shows it: the usual way straight, what happens sometimes above it.
function drawMap(sel){const Y=128,U=22,ink="#2c2418";let s="";
const box=(x,y,lines,app,role,on)=>{s+=`<text x="${x+65}" y="${y-7}" font-size="12" text-anchor="middle" fill="#6b5f4e">${app}</text><rect x="${x}" y="${y}" width="130" height="50" rx="7" fill="${on?"#f6e9da":"#fff"}" stroke="${on?"#c07830":ink}" stroke-width="${on?3:1.6}"/>`+lines.map((t,i)=>`<text x="${x+65}" y="${y+(lines.length>1?22:30)+i*15}" font-size="12.5" text-anchor="middle" ${on?'font-weight="700"':""}>${t}</text>`).join("")+(role?`<text x="${x+65}" y="${y+66}" font-size="12" text-anchor="middle" fill="#6b5f4e">${role}</text>`:"");};
const ln=(d,dash)=>{s+=`<path d="${d}" fill="none" stroke="${ink}" stroke-width="1.5" marker-end="url(#a)" ${dash?'stroke-dasharray="4 3"':""}/>`;};
const gw=(x)=>{s+=`<path d="M${x} ${Y+7}l18 18l-18 18l-18 -18z" fill="#fff" stroke="${ink}" stroke-width="1.6"/><path d="M${x-6} ${Y+19}l12 12M${x+6} ${Y+19}l-12 12" stroke="${ink}" stroke-width="2"/>`;};
const lab=(x,y,t,a)=>{s+=`<text x="${x}" y="${y}" font-size="12" text-anchor="${a||"start"}">${t}</text>`;};
const c=Y+25,u=U+25+6;
s+=`<circle cx="34" cy="${c}" r="15" fill="#fff" stroke="${ink}" stroke-width="1.6"/>`;lab(34,c+32,"An order","middle");lab(34,c+47,"arrives","middle");
ln(`M49 ${c}H78`);box(80,Y,["Find the","customer"],"Order Desk","Sales assistant",sel==="find");ln(`M210 ${c}H240`);gw(260);ln(`M278 ${c}H500`);
ln(`M260 ${Y+7}V${u}H308`);box(310,U+6,["Create the new","customer"],"Order Desk","",sel==="create");ln(`M440 ${u}H520V${Y+5}`);lab(252,U+38,"no account","end");lab(252,U+53,"found","end");
gw(520);ln(`M538 ${c}H566`);box(568,Y,["Enter the order"],"Order Desk","Sales assistant",sel==="enter");ln(`M698 ${c}H726`);gw(746);ln(`M764 ${c}H1080`);
ln(`M746 ${Y+7}V${u}H808`);box(810,U+6,["Print the order","confirmation"],"Order Desk","",sel==="print");ln(`M940 ${u}H958`);box(960,U+6,["Look up the","SAP material"],"Notepad","",sel==="sap");ln(`M1090 ${u}H1100V${Y+5}`);lab(738,U+38,"customer asks","end");lab(738,U+53,"for a print","end");
gw(1100);ln(`M1118 ${c}H1146`);box(1148,Y,["Add the order to","the tracking sheet"],"Excel","Sales assistant",sel==="sheet");ln(`M1278 ${c}H1292`);s+=`<circle cx="1308" cy="${c}" r="14" fill="#fff" stroke="${ink}" stroke-width="3.4"/>`;
ln(`M746 ${Y+43}V${Y+86}H145V${Y+72}`,1);lab(330,Y+81,"wrong customer selected");
return `<svg width="1326" height="226" viewBox="6 0 1330 226"><defs><marker id="a" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="${ink}"/></marker></defs>${s}</svg>`;}
