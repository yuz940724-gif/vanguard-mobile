(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const s of document.querySelectorAll('link[rel="modulepreload"]'))i(s);new MutationObserver(s=>{for(const r of s)if(r.type==="childList")for(const o of r.addedNodes)o.tagName==="LINK"&&o.rel==="modulepreload"&&i(o)}).observe(document,{childList:!0,subtree:!0});function t(s){const r={};return s.integrity&&(r.integrity=s.integrity),s.referrerPolicy&&(r.referrerPolicy=s.referrerPolicy),s.crossOrigin==="use-credentials"?r.credentials="include":s.crossOrigin==="anonymous"?r.credentials="omit":r.credentials="same-origin",r}function i(s){if(s.ep)return;s.ep=!0;const r=t(s);fetch(s.href,r)}})();function _f(n){const e=new Uint8Array(n),t=e.indexOf(10);if(t<0)throw new Error("malformed asset response: no header terminator");const i=new TextDecoder().decode(e.subarray(0,t)),s=JSON.parse(i),r=e.subarray(t+1);return{header:s,body:r}}async function vf(n,e){if(!n.ok){const t=await n.text().catch(()=>n.statusText);throw new Error(`${e} failed (${n.status}): ${t}`)}return n}async function Wn(n){const e=await vf(await fetch(n),`sprite ${n}`),{header:t,body:i}=_f(await e.arrayBuffer()),s=t.atlasWidth,r=t.atlasHeight,o=t.colorBytes,a=t.maskBytes??0;let c=0;const l={format:"rgba",width:s,height:r,bytes:i.subarray(c,c+o)};c+=o;const u=a>0?{format:"rgba",width:s,height:r,bytes:i.subarray(c,c+a)}:void 0;c+=a;const f=t.shadowFrameBase,d=t.sequence,m=t.renderScale;let g;const _=t.turret;if(_){const p={format:"rgba",width:_.atlasWidth,height:_.atlasHeight,bytes:i.subarray(c,c+_.colorBytes)};c+=_.colorBytes;const y=_.maskBytes>0?{format:"rgba",width:_.atlasWidth,height:_.atlasHeight,bytes:i.subarray(c,c+_.maskBytes)}:void 0;c+=_.maskBytes,g={frameCount:_.frameCount,spriteWidth:_.spriteWidth,spriteHeight:_.spriteHeight,color:p,frames:_.frames,pivot:_.pivot,...y?{remap:y}:{}}}return{name:t.name,frameCount:t.frameCount,spriteWidth:t.spriteWidth,spriteHeight:t.spriteHeight,color:l,frames:t.frames,...u?{remap:u}:{},...t.placeholder?{placeholder:!0}:{},...typeof f=="number"?{shadowFrameBase:f}:{},...d?{sequence:d}:{},...typeof m=="number"?{renderScale:m}:{},...g?{turret:g}:{}}}async function Dh(n){const e=await vf(await fetch(n),`terrain ${n}`),{header:t,body:i}=_f(await e.arrayBuffer()),s=t.atlasWidth,r=t.atlasHeight,o=t.atlasBytes,a={format:"rgba",width:s,height:r,bytes:i.subarray(0,o)},c=t.stats;return{theater:t.theater,tileWidth:t.tileWidth,tileHeight:t.tileHeight,atlas:a,tiles:t.tiles,...c?{stats:c}:{}}}const xf=60,yf=30,$n=xf/2,qn=yf/2,Lh=qn,Fr=256;function Gn(n,e,t=0){return{sx:(n-e)*$n,sy:(n+e)*qn-t*Lh}}function Fi(n,e,t=0){return Gn(n/Fr,e/Fr,t)}function Uh(n,e){const t=n/xf,i=e/yf;return{cx:t+i,cy:i-t}}function Nh(n,e){const{cx:t,cy:i}=Uh(n,e);return{x:Math.floor(t),y:Math.floor(i)}}function Hi(n,e){return n+e}const Sf={facings:8,sequenceStart:0,startSector:0,clockwise:!0},ba={facings:32,sequenceStart:0,startSector:0,clockwise:!0},Ws=65536;function Mf(n,e){if(e<=0)return 0;const t=(Math.trunc(n)%Ws+Ws)%Ws,i=Ws/e;return Math.round(t/i)%e}function Ef(n,e=Sf){let i=Mf(n,e.facings)-e.startSector;return e.clockwise||(i=-i),(i%e.facings+e.facings)%e.facings}function Oh(n,e=Sf,t=1/0){const i=Ef(n,e),s=e.sequenceStart+i;return s>=0&&s<t?s:0}const Mc="169",Fh=0,al=1,Bh=2,bf=1,kh=2,bn=3,Kn=0,Bt=1,jt=2,Xn=0,Zt=1,Br=2,cl=3,ll=4,Hh=5,fi=100,zh=101,Gh=102,Vh=103,Wh=104,Xh=200,Yh=201,$h=202,qh=203,Ta=204,Aa=205,Kh=206,jh=207,Zh=208,Jh=209,Qh=210,ep=211,tp=212,np=213,ip=214,wa=0,Ca=1,Ra=2,Xi=3,Ia=4,Pa=5,Da=6,La=7,Tf=0,sp=1,rp=2,Yn=0,op=1,ap=2,cp=3,lp=4,up=5,fp=6,dp=7,Af=300,Yi=301,$i=302,Ua=303,Na=304,co=306,Oa=1e3,wn=1001,Fa=1002,Et=1003,hp=1004,Xs=1005,Yt=1006,Lo=1007,hi=1008,Pn=1009,wf=1010,Cf=1011,Ss=1012,Ec=1013,gi=1014,Cn=1015,Ps=1016,bc=1017,Tc=1018,qi=1020,Rf=35902,If=1021,Pf=1022,Ft=1023,Df=1024,Lf=1025,zi=1026,Ki=1027,Uf=1028,Ac=1029,Nf=1030,wc=1031,Cc=1033,Er=33776,br=33777,Tr=33778,Ar=33779,Ba=35840,ka=35841,Ha=35842,za=35843,Ga=36196,Va=37492,Wa=37496,Xa=37808,Ya=37809,$a=37810,qa=37811,Ka=37812,ja=37813,Za=37814,Ja=37815,Qa=37816,ec=37817,tc=37818,nc=37819,ic=37820,sc=37821,wr=36492,rc=36494,oc=36495,Of=36283,ac=36284,cc=36285,lc=36286,pp=3200,mp=3201,gp=0,_p=1,Hn="",un="srgb",Qn="srgb-linear",Rc="display-p3",lo="display-p3-linear",kr="linear",lt="srgb",Hr="rec709",zr="p3",Mi=7680,ul=519,vp=512,xp=513,yp=514,Ff=515,Sp=516,Mp=517,Ep=518,bp=519,fl=35044,dl="300 es",Rn=2e3,Gr=2001;class ts{addEventListener(e,t){this._listeners===void 0&&(this._listeners={});const i=this._listeners;i[e]===void 0&&(i[e]=[]),i[e].indexOf(t)===-1&&i[e].push(t)}hasEventListener(e,t){if(this._listeners===void 0)return!1;const i=this._listeners;return i[e]!==void 0&&i[e].indexOf(t)!==-1}removeEventListener(e,t){if(this._listeners===void 0)return;const s=this._listeners[e];if(s!==void 0){const r=s.indexOf(t);r!==-1&&s.splice(r,1)}}dispatchEvent(e){if(this._listeners===void 0)return;const i=this._listeners[e.type];if(i!==void 0){e.target=this;const s=i.slice(0);for(let r=0,o=s.length;r<o;r++)s[r].call(this,e);e.target=null}}}const At=["00","01","02","03","04","05","06","07","08","09","0a","0b","0c","0d","0e","0f","10","11","12","13","14","15","16","17","18","19","1a","1b","1c","1d","1e","1f","20","21","22","23","24","25","26","27","28","29","2a","2b","2c","2d","2e","2f","30","31","32","33","34","35","36","37","38","39","3a","3b","3c","3d","3e","3f","40","41","42","43","44","45","46","47","48","49","4a","4b","4c","4d","4e","4f","50","51","52","53","54","55","56","57","58","59","5a","5b","5c","5d","5e","5f","60","61","62","63","64","65","66","67","68","69","6a","6b","6c","6d","6e","6f","70","71","72","73","74","75","76","77","78","79","7a","7b","7c","7d","7e","7f","80","81","82","83","84","85","86","87","88","89","8a","8b","8c","8d","8e","8f","90","91","92","93","94","95","96","97","98","99","9a","9b","9c","9d","9e","9f","a0","a1","a2","a3","a4","a5","a6","a7","a8","a9","aa","ab","ac","ad","ae","af","b0","b1","b2","b3","b4","b5","b6","b7","b8","b9","ba","bb","bc","bd","be","bf","c0","c1","c2","c3","c4","c5","c6","c7","c8","c9","ca","cb","cc","cd","ce","cf","d0","d1","d2","d3","d4","d5","d6","d7","d8","d9","da","db","dc","dd","de","df","e0","e1","e2","e3","e4","e5","e6","e7","e8","e9","ea","eb","ec","ed","ee","ef","f0","f1","f2","f3","f4","f5","f6","f7","f8","f9","fa","fb","fc","fd","fe","ff"],Uo=Math.PI/180,uc=180/Math.PI;function Ds(){const n=Math.random()*4294967295|0,e=Math.random()*4294967295|0,t=Math.random()*4294967295|0,i=Math.random()*4294967295|0;return(At[n&255]+At[n>>8&255]+At[n>>16&255]+At[n>>24&255]+"-"+At[e&255]+At[e>>8&255]+"-"+At[e>>16&15|64]+At[e>>24&255]+"-"+At[t&63|128]+At[t>>8&255]+"-"+At[t>>16&255]+At[t>>24&255]+At[i&255]+At[i>>8&255]+At[i>>16&255]+At[i>>24&255]).toLowerCase()}function Ot(n,e,t){return Math.max(e,Math.min(t,n))}function Tp(n,e){return(n%e+e)%e}function No(n,e,t){return(1-t)*n+t*e}function os(n,e){switch(e.constructor){case Float32Array:return n;case Uint32Array:return n/4294967295;case Uint16Array:return n/65535;case Uint8Array:return n/255;case Int32Array:return Math.max(n/2147483647,-1);case Int16Array:return Math.max(n/32767,-1);case Int8Array:return Math.max(n/127,-1);default:throw new Error("Invalid component type.")}}function Nt(n,e){switch(e.constructor){case Float32Array:return n;case Uint32Array:return Math.round(n*4294967295);case Uint16Array:return Math.round(n*65535);case Uint8Array:return Math.round(n*255);case Int32Array:return Math.round(n*2147483647);case Int16Array:return Math.round(n*32767);case Int8Array:return Math.round(n*127);default:throw new Error("Invalid component type.")}}class rt{constructor(e=0,t=0){rt.prototype.isVector2=!0,this.x=e,this.y=t}get width(){return this.x}set width(e){this.x=e}get height(){return this.y}set height(e){this.y=e}set(e,t){return this.x=e,this.y=t,this}setScalar(e){return this.x=e,this.y=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;default:throw new Error("index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;default:throw new Error("index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y)}copy(e){return this.x=e.x,this.y=e.y,this}add(e){return this.x+=e.x,this.y+=e.y,this}addScalar(e){return this.x+=e,this.y+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this}subScalar(e){return this.x-=e,this.y-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this}multiply(e){return this.x*=e.x,this.y*=e.y,this}multiplyScalar(e){return this.x*=e,this.y*=e,this}divide(e){return this.x/=e.x,this.y/=e.y,this}divideScalar(e){return this.multiplyScalar(1/e)}applyMatrix3(e){const t=this.x,i=this.y,s=e.elements;return this.x=s[0]*t+s[3]*i+s[6],this.y=s[1]*t+s[4]*i+s[7],this}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this}clamp(e,t){return this.x=Math.max(e.x,Math.min(t.x,this.x)),this.y=Math.max(e.y,Math.min(t.y,this.y)),this}clampScalar(e,t){return this.x=Math.max(e,Math.min(t,this.x)),this.y=Math.max(e,Math.min(t,this.y)),this}clampLength(e,t){const i=this.length();return this.divideScalar(i||1).multiplyScalar(Math.max(e,Math.min(t,i)))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this}negate(){return this.x=-this.x,this.y=-this.y,this}dot(e){return this.x*e.x+this.y*e.y}cross(e){return this.x*e.y-this.y*e.x}lengthSq(){return this.x*this.x+this.y*this.y}length(){return Math.sqrt(this.x*this.x+this.y*this.y)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)}normalize(){return this.divideScalar(this.length()||1)}angle(){return Math.atan2(-this.y,-this.x)+Math.PI}angleTo(e){const t=Math.sqrt(this.lengthSq()*e.lengthSq());if(t===0)return Math.PI/2;const i=this.dot(e)/t;return Math.acos(Ot(i,-1,1))}distanceTo(e){return Math.sqrt(this.distanceToSquared(e))}distanceToSquared(e){const t=this.x-e.x,i=this.y-e.y;return t*t+i*i}manhattanDistanceTo(e){return Math.abs(this.x-e.x)+Math.abs(this.y-e.y)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this}lerpVectors(e,t,i){return this.x=e.x+(t.x-e.x)*i,this.y=e.y+(t.y-e.y)*i,this}equals(e){return e.x===this.x&&e.y===this.y}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this}rotateAround(e,t){const i=Math.cos(t),s=Math.sin(t),r=this.x-e.x,o=this.y-e.y;return this.x=r*i-o*s+e.x,this.y=r*s+o*i+e.y,this}random(){return this.x=Math.random(),this.y=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y}}class Ne{constructor(e,t,i,s,r,o,a,c,l){Ne.prototype.isMatrix3=!0,this.elements=[1,0,0,0,1,0,0,0,1],e!==void 0&&this.set(e,t,i,s,r,o,a,c,l)}set(e,t,i,s,r,o,a,c,l){const u=this.elements;return u[0]=e,u[1]=s,u[2]=a,u[3]=t,u[4]=r,u[5]=c,u[6]=i,u[7]=o,u[8]=l,this}identity(){return this.set(1,0,0,0,1,0,0,0,1),this}copy(e){const t=this.elements,i=e.elements;return t[0]=i[0],t[1]=i[1],t[2]=i[2],t[3]=i[3],t[4]=i[4],t[5]=i[5],t[6]=i[6],t[7]=i[7],t[8]=i[8],this}extractBasis(e,t,i){return e.setFromMatrix3Column(this,0),t.setFromMatrix3Column(this,1),i.setFromMatrix3Column(this,2),this}setFromMatrix4(e){const t=e.elements;return this.set(t[0],t[4],t[8],t[1],t[5],t[9],t[2],t[6],t[10]),this}multiply(e){return this.multiplyMatrices(this,e)}premultiply(e){return this.multiplyMatrices(e,this)}multiplyMatrices(e,t){const i=e.elements,s=t.elements,r=this.elements,o=i[0],a=i[3],c=i[6],l=i[1],u=i[4],f=i[7],d=i[2],m=i[5],g=i[8],_=s[0],h=s[3],p=s[6],y=s[1],x=s[4],b=s[7],C=s[2],w=s[5],T=s[8];return r[0]=o*_+a*y+c*C,r[3]=o*h+a*x+c*w,r[6]=o*p+a*b+c*T,r[1]=l*_+u*y+f*C,r[4]=l*h+u*x+f*w,r[7]=l*p+u*b+f*T,r[2]=d*_+m*y+g*C,r[5]=d*h+m*x+g*w,r[8]=d*p+m*b+g*T,this}multiplyScalar(e){const t=this.elements;return t[0]*=e,t[3]*=e,t[6]*=e,t[1]*=e,t[4]*=e,t[7]*=e,t[2]*=e,t[5]*=e,t[8]*=e,this}determinant(){const e=this.elements,t=e[0],i=e[1],s=e[2],r=e[3],o=e[4],a=e[5],c=e[6],l=e[7],u=e[8];return t*o*u-t*a*l-i*r*u+i*a*c+s*r*l-s*o*c}invert(){const e=this.elements,t=e[0],i=e[1],s=e[2],r=e[3],o=e[4],a=e[5],c=e[6],l=e[7],u=e[8],f=u*o-a*l,d=a*c-u*r,m=l*r-o*c,g=t*f+i*d+s*m;if(g===0)return this.set(0,0,0,0,0,0,0,0,0);const _=1/g;return e[0]=f*_,e[1]=(s*l-u*i)*_,e[2]=(a*i-s*o)*_,e[3]=d*_,e[4]=(u*t-s*c)*_,e[5]=(s*r-a*t)*_,e[6]=m*_,e[7]=(i*c-l*t)*_,e[8]=(o*t-i*r)*_,this}transpose(){let e;const t=this.elements;return e=t[1],t[1]=t[3],t[3]=e,e=t[2],t[2]=t[6],t[6]=e,e=t[5],t[5]=t[7],t[7]=e,this}getNormalMatrix(e){return this.setFromMatrix4(e).invert().transpose()}transposeIntoArray(e){const t=this.elements;return e[0]=t[0],e[1]=t[3],e[2]=t[6],e[3]=t[1],e[4]=t[4],e[5]=t[7],e[6]=t[2],e[7]=t[5],e[8]=t[8],this}setUvTransform(e,t,i,s,r,o,a){const c=Math.cos(r),l=Math.sin(r);return this.set(i*c,i*l,-i*(c*o+l*a)+o+e,-s*l,s*c,-s*(-l*o+c*a)+a+t,0,0,1),this}scale(e,t){return this.premultiply(Oo.makeScale(e,t)),this}rotate(e){return this.premultiply(Oo.makeRotation(-e)),this}translate(e,t){return this.premultiply(Oo.makeTranslation(e,t)),this}makeTranslation(e,t){return e.isVector2?this.set(1,0,e.x,0,1,e.y,0,0,1):this.set(1,0,e,0,1,t,0,0,1),this}makeRotation(e){const t=Math.cos(e),i=Math.sin(e);return this.set(t,-i,0,i,t,0,0,0,1),this}makeScale(e,t){return this.set(e,0,0,0,t,0,0,0,1),this}equals(e){const t=this.elements,i=e.elements;for(let s=0;s<9;s++)if(t[s]!==i[s])return!1;return!0}fromArray(e,t=0){for(let i=0;i<9;i++)this.elements[i]=e[i+t];return this}toArray(e=[],t=0){const i=this.elements;return e[t]=i[0],e[t+1]=i[1],e[t+2]=i[2],e[t+3]=i[3],e[t+4]=i[4],e[t+5]=i[5],e[t+6]=i[6],e[t+7]=i[7],e[t+8]=i[8],e}clone(){return new this.constructor().fromArray(this.elements)}}const Oo=new Ne;function Bf(n){for(let e=n.length-1;e>=0;--e)if(n[e]>=65535)return!0;return!1}function Vr(n){return document.createElementNS("http://www.w3.org/1999/xhtml",n)}function Ap(){const n=Vr("canvas");return n.style.display="block",n}const hl={};function Cr(n){n in hl||(hl[n]=!0,console.warn(n))}function wp(n,e,t){return new Promise(function(i,s){function r(){switch(n.clientWaitSync(e,n.SYNC_FLUSH_COMMANDS_BIT,0)){case n.WAIT_FAILED:s();break;case n.TIMEOUT_EXPIRED:setTimeout(r,t);break;default:i()}}setTimeout(r,t)})}function Cp(n){const e=n.elements;e[2]=.5*e[2]+.5*e[3],e[6]=.5*e[6]+.5*e[7],e[10]=.5*e[10]+.5*e[11],e[14]=.5*e[14]+.5*e[15]}function Rp(n){const e=n.elements;e[11]===-1?(e[10]=-e[10]-1,e[14]=-e[14]):(e[10]=-e[10],e[14]=-e[14]+1)}const pl=new Ne().set(.8224621,.177538,0,.0331941,.9668058,0,.0170827,.0723974,.9105199),ml=new Ne().set(1.2249401,-.2249404,0,-.0420569,1.0420571,0,-.0196376,-.0786361,1.0982735),as={[Qn]:{transfer:kr,primaries:Hr,luminanceCoefficients:[.2126,.7152,.0722],toReference:n=>n,fromReference:n=>n},[un]:{transfer:lt,primaries:Hr,luminanceCoefficients:[.2126,.7152,.0722],toReference:n=>n.convertSRGBToLinear(),fromReference:n=>n.convertLinearToSRGB()},[lo]:{transfer:kr,primaries:zr,luminanceCoefficients:[.2289,.6917,.0793],toReference:n=>n.applyMatrix3(ml),fromReference:n=>n.applyMatrix3(pl)},[Rc]:{transfer:lt,primaries:zr,luminanceCoefficients:[.2289,.6917,.0793],toReference:n=>n.convertSRGBToLinear().applyMatrix3(ml),fromReference:n=>n.applyMatrix3(pl).convertLinearToSRGB()}},Ip=new Set([Qn,lo]),Qe={enabled:!0,_workingColorSpace:Qn,get workingColorSpace(){return this._workingColorSpace},set workingColorSpace(n){if(!Ip.has(n))throw new Error(`Unsupported working color space, "${n}".`);this._workingColorSpace=n},convert:function(n,e,t){if(this.enabled===!1||e===t||!e||!t)return n;const i=as[e].toReference,s=as[t].fromReference;return s(i(n))},fromWorkingColorSpace:function(n,e){return this.convert(n,this._workingColorSpace,e)},toWorkingColorSpace:function(n,e){return this.convert(n,e,this._workingColorSpace)},getPrimaries:function(n){return as[n].primaries},getTransfer:function(n){return n===Hn?kr:as[n].transfer},getLuminanceCoefficients:function(n,e=this._workingColorSpace){return n.fromArray(as[e].luminanceCoefficients)}};function Gi(n){return n<.04045?n*.0773993808:Math.pow(n*.9478672986+.0521327014,2.4)}function Fo(n){return n<.0031308?n*12.92:1.055*Math.pow(n,.41666)-.055}let Ei;class Pp{static getDataURL(e){if(/^data:/i.test(e.src)||typeof HTMLCanvasElement>"u")return e.src;let t;if(e instanceof HTMLCanvasElement)t=e;else{Ei===void 0&&(Ei=Vr("canvas")),Ei.width=e.width,Ei.height=e.height;const i=Ei.getContext("2d");e instanceof ImageData?i.putImageData(e,0,0):i.drawImage(e,0,0,e.width,e.height),t=Ei}return t.width>2048||t.height>2048?(console.warn("THREE.ImageUtils.getDataURL: Image converted to jpg for performance reasons",e),t.toDataURL("image/jpeg",.6)):t.toDataURL("image/png")}static sRGBToLinear(e){if(typeof HTMLImageElement<"u"&&e instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&e instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&e instanceof ImageBitmap){const t=Vr("canvas");t.width=e.width,t.height=e.height;const i=t.getContext("2d");i.drawImage(e,0,0,e.width,e.height);const s=i.getImageData(0,0,e.width,e.height),r=s.data;for(let o=0;o<r.length;o++)r[o]=Gi(r[o]/255)*255;return i.putImageData(s,0,0),t}else if(e.data){const t=e.data.slice(0);for(let i=0;i<t.length;i++)t instanceof Uint8Array||t instanceof Uint8ClampedArray?t[i]=Math.floor(Gi(t[i]/255)*255):t[i]=Gi(t[i]);return{data:t,width:e.width,height:e.height}}else return console.warn("THREE.ImageUtils.sRGBToLinear(): Unsupported image type. No color space conversion applied."),e}}let Dp=0;class kf{constructor(e=null){this.isSource=!0,Object.defineProperty(this,"id",{value:Dp++}),this.uuid=Ds(),this.data=e,this.dataReady=!0,this.version=0}set needsUpdate(e){e===!0&&this.version++}toJSON(e){const t=e===void 0||typeof e=="string";if(!t&&e.images[this.uuid]!==void 0)return e.images[this.uuid];const i={uuid:this.uuid,url:""},s=this.data;if(s!==null){let r;if(Array.isArray(s)){r=[];for(let o=0,a=s.length;o<a;o++)s[o].isDataTexture?r.push(Bo(s[o].image)):r.push(Bo(s[o]))}else r=Bo(s);i.url=r}return t||(e.images[this.uuid]=i),i}}function Bo(n){return typeof HTMLImageElement<"u"&&n instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&n instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&n instanceof ImageBitmap?Pp.getDataURL(n):n.data?{data:Array.from(n.data),width:n.width,height:n.height,type:n.data.constructor.name}:(console.warn("THREE.Texture: Unable to serialize Texture."),{})}let Lp=0;class Pt extends ts{constructor(e=Pt.DEFAULT_IMAGE,t=Pt.DEFAULT_MAPPING,i=wn,s=wn,r=Yt,o=hi,a=Ft,c=Pn,l=Pt.DEFAULT_ANISOTROPY,u=Hn){super(),this.isTexture=!0,Object.defineProperty(this,"id",{value:Lp++}),this.uuid=Ds(),this.name="",this.source=new kf(e),this.mipmaps=[],this.mapping=t,this.channel=0,this.wrapS=i,this.wrapT=s,this.magFilter=r,this.minFilter=o,this.anisotropy=l,this.format=a,this.internalFormat=null,this.type=c,this.offset=new rt(0,0),this.repeat=new rt(1,1),this.center=new rt(0,0),this.rotation=0,this.matrixAutoUpdate=!0,this.matrix=new Ne,this.generateMipmaps=!0,this.premultiplyAlpha=!1,this.flipY=!0,this.unpackAlignment=4,this.colorSpace=u,this.userData={},this.version=0,this.onUpdate=null,this.isRenderTargetTexture=!1,this.pmremVersion=0}get image(){return this.source.data}set image(e=null){this.source.data=e}updateMatrix(){this.matrix.setUvTransform(this.offset.x,this.offset.y,this.repeat.x,this.repeat.y,this.rotation,this.center.x,this.center.y)}clone(){return new this.constructor().copy(this)}copy(e){return this.name=e.name,this.source=e.source,this.mipmaps=e.mipmaps.slice(0),this.mapping=e.mapping,this.channel=e.channel,this.wrapS=e.wrapS,this.wrapT=e.wrapT,this.magFilter=e.magFilter,this.minFilter=e.minFilter,this.anisotropy=e.anisotropy,this.format=e.format,this.internalFormat=e.internalFormat,this.type=e.type,this.offset.copy(e.offset),this.repeat.copy(e.repeat),this.center.copy(e.center),this.rotation=e.rotation,this.matrixAutoUpdate=e.matrixAutoUpdate,this.matrix.copy(e.matrix),this.generateMipmaps=e.generateMipmaps,this.premultiplyAlpha=e.premultiplyAlpha,this.flipY=e.flipY,this.unpackAlignment=e.unpackAlignment,this.colorSpace=e.colorSpace,this.userData=JSON.parse(JSON.stringify(e.userData)),this.needsUpdate=!0,this}toJSON(e){const t=e===void 0||typeof e=="string";if(!t&&e.textures[this.uuid]!==void 0)return e.textures[this.uuid];const i={metadata:{version:4.6,type:"Texture",generator:"Texture.toJSON"},uuid:this.uuid,name:this.name,image:this.source.toJSON(e).uuid,mapping:this.mapping,channel:this.channel,repeat:[this.repeat.x,this.repeat.y],offset:[this.offset.x,this.offset.y],center:[this.center.x,this.center.y],rotation:this.rotation,wrap:[this.wrapS,this.wrapT],format:this.format,internalFormat:this.internalFormat,type:this.type,colorSpace:this.colorSpace,minFilter:this.minFilter,magFilter:this.magFilter,anisotropy:this.anisotropy,flipY:this.flipY,generateMipmaps:this.generateMipmaps,premultiplyAlpha:this.premultiplyAlpha,unpackAlignment:this.unpackAlignment};return Object.keys(this.userData).length>0&&(i.userData=this.userData),t||(e.textures[this.uuid]=i),i}dispose(){this.dispatchEvent({type:"dispose"})}transformUv(e){if(this.mapping!==Af)return e;if(e.applyMatrix3(this.matrix),e.x<0||e.x>1)switch(this.wrapS){case Oa:e.x=e.x-Math.floor(e.x);break;case wn:e.x=e.x<0?0:1;break;case Fa:Math.abs(Math.floor(e.x)%2)===1?e.x=Math.ceil(e.x)-e.x:e.x=e.x-Math.floor(e.x);break}if(e.y<0||e.y>1)switch(this.wrapT){case Oa:e.y=e.y-Math.floor(e.y);break;case wn:e.y=e.y<0?0:1;break;case Fa:Math.abs(Math.floor(e.y)%2)===1?e.y=Math.ceil(e.y)-e.y:e.y=e.y-Math.floor(e.y);break}return this.flipY&&(e.y=1-e.y),e}set needsUpdate(e){e===!0&&(this.version++,this.source.needsUpdate=!0)}set needsPMREMUpdate(e){e===!0&&this.pmremVersion++}}Pt.DEFAULT_IMAGE=null;Pt.DEFAULT_MAPPING=Af;Pt.DEFAULT_ANISOTROPY=1;class ht{constructor(e=0,t=0,i=0,s=1){ht.prototype.isVector4=!0,this.x=e,this.y=t,this.z=i,this.w=s}get width(){return this.z}set width(e){this.z=e}get height(){return this.w}set height(e){this.w=e}set(e,t,i,s){return this.x=e,this.y=t,this.z=i,this.w=s,this}setScalar(e){return this.x=e,this.y=e,this.z=e,this.w=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setZ(e){return this.z=e,this}setW(e){return this.w=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;case 2:this.z=t;break;case 3:this.w=t;break;default:throw new Error("index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;case 2:return this.z;case 3:return this.w;default:throw new Error("index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y,this.z,this.w)}copy(e){return this.x=e.x,this.y=e.y,this.z=e.z,this.w=e.w!==void 0?e.w:1,this}add(e){return this.x+=e.x,this.y+=e.y,this.z+=e.z,this.w+=e.w,this}addScalar(e){return this.x+=e,this.y+=e,this.z+=e,this.w+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this.z=e.z+t.z,this.w=e.w+t.w,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this.z+=e.z*t,this.w+=e.w*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this.z-=e.z,this.w-=e.w,this}subScalar(e){return this.x-=e,this.y-=e,this.z-=e,this.w-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this.z=e.z-t.z,this.w=e.w-t.w,this}multiply(e){return this.x*=e.x,this.y*=e.y,this.z*=e.z,this.w*=e.w,this}multiplyScalar(e){return this.x*=e,this.y*=e,this.z*=e,this.w*=e,this}applyMatrix4(e){const t=this.x,i=this.y,s=this.z,r=this.w,o=e.elements;return this.x=o[0]*t+o[4]*i+o[8]*s+o[12]*r,this.y=o[1]*t+o[5]*i+o[9]*s+o[13]*r,this.z=o[2]*t+o[6]*i+o[10]*s+o[14]*r,this.w=o[3]*t+o[7]*i+o[11]*s+o[15]*r,this}divideScalar(e){return this.multiplyScalar(1/e)}setAxisAngleFromQuaternion(e){this.w=2*Math.acos(e.w);const t=Math.sqrt(1-e.w*e.w);return t<1e-4?(this.x=1,this.y=0,this.z=0):(this.x=e.x/t,this.y=e.y/t,this.z=e.z/t),this}setAxisAngleFromRotationMatrix(e){let t,i,s,r;const c=e.elements,l=c[0],u=c[4],f=c[8],d=c[1],m=c[5],g=c[9],_=c[2],h=c[6],p=c[10];if(Math.abs(u-d)<.01&&Math.abs(f-_)<.01&&Math.abs(g-h)<.01){if(Math.abs(u+d)<.1&&Math.abs(f+_)<.1&&Math.abs(g+h)<.1&&Math.abs(l+m+p-3)<.1)return this.set(1,0,0,0),this;t=Math.PI;const x=(l+1)/2,b=(m+1)/2,C=(p+1)/2,w=(u+d)/4,T=(f+_)/4,R=(g+h)/4;return x>b&&x>C?x<.01?(i=0,s=.707106781,r=.707106781):(i=Math.sqrt(x),s=w/i,r=T/i):b>C?b<.01?(i=.707106781,s=0,r=.707106781):(s=Math.sqrt(b),i=w/s,r=R/s):C<.01?(i=.707106781,s=.707106781,r=0):(r=Math.sqrt(C),i=T/r,s=R/r),this.set(i,s,r,t),this}let y=Math.sqrt((h-g)*(h-g)+(f-_)*(f-_)+(d-u)*(d-u));return Math.abs(y)<.001&&(y=1),this.x=(h-g)/y,this.y=(f-_)/y,this.z=(d-u)/y,this.w=Math.acos((l+m+p-1)/2),this}setFromMatrixPosition(e){const t=e.elements;return this.x=t[12],this.y=t[13],this.z=t[14],this.w=t[15],this}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this.z=Math.min(this.z,e.z),this.w=Math.min(this.w,e.w),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this.z=Math.max(this.z,e.z),this.w=Math.max(this.w,e.w),this}clamp(e,t){return this.x=Math.max(e.x,Math.min(t.x,this.x)),this.y=Math.max(e.y,Math.min(t.y,this.y)),this.z=Math.max(e.z,Math.min(t.z,this.z)),this.w=Math.max(e.w,Math.min(t.w,this.w)),this}clampScalar(e,t){return this.x=Math.max(e,Math.min(t,this.x)),this.y=Math.max(e,Math.min(t,this.y)),this.z=Math.max(e,Math.min(t,this.z)),this.w=Math.max(e,Math.min(t,this.w)),this}clampLength(e,t){const i=this.length();return this.divideScalar(i||1).multiplyScalar(Math.max(e,Math.min(t,i)))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this.w=Math.floor(this.w),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this.w=Math.ceil(this.w),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this.w=Math.round(this.w),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this.w=Math.trunc(this.w),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this.w=-this.w,this}dot(e){return this.x*e.x+this.y*e.y+this.z*e.z+this.w*e.w}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)+Math.abs(this.w)}normalize(){return this.divideScalar(this.length()||1)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this.z+=(e.z-this.z)*t,this.w+=(e.w-this.w)*t,this}lerpVectors(e,t,i){return this.x=e.x+(t.x-e.x)*i,this.y=e.y+(t.y-e.y)*i,this.z=e.z+(t.z-e.z)*i,this.w=e.w+(t.w-e.w)*i,this}equals(e){return e.x===this.x&&e.y===this.y&&e.z===this.z&&e.w===this.w}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this.z=e[t+2],this.w=e[t+3],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e[t+2]=this.z,e[t+3]=this.w,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this.z=e.getZ(t),this.w=e.getW(t),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this.w=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z,yield this.w}}class Up extends ts{constructor(e=1,t=1,i={}){super(),this.isRenderTarget=!0,this.width=e,this.height=t,this.depth=1,this.scissor=new ht(0,0,e,t),this.scissorTest=!1,this.viewport=new ht(0,0,e,t);const s={width:e,height:t,depth:1};i=Object.assign({generateMipmaps:!1,internalFormat:null,minFilter:Yt,depthBuffer:!0,stencilBuffer:!1,resolveDepthBuffer:!0,resolveStencilBuffer:!0,depthTexture:null,samples:0,count:1},i);const r=new Pt(s,i.mapping,i.wrapS,i.wrapT,i.magFilter,i.minFilter,i.format,i.type,i.anisotropy,i.colorSpace);r.flipY=!1,r.generateMipmaps=i.generateMipmaps,r.internalFormat=i.internalFormat,this.textures=[];const o=i.count;for(let a=0;a<o;a++)this.textures[a]=r.clone(),this.textures[a].isRenderTargetTexture=!0;this.depthBuffer=i.depthBuffer,this.stencilBuffer=i.stencilBuffer,this.resolveDepthBuffer=i.resolveDepthBuffer,this.resolveStencilBuffer=i.resolveStencilBuffer,this.depthTexture=i.depthTexture,this.samples=i.samples}get texture(){return this.textures[0]}set texture(e){this.textures[0]=e}setSize(e,t,i=1){if(this.width!==e||this.height!==t||this.depth!==i){this.width=e,this.height=t,this.depth=i;for(let s=0,r=this.textures.length;s<r;s++)this.textures[s].image.width=e,this.textures[s].image.height=t,this.textures[s].image.depth=i;this.dispose()}this.viewport.set(0,0,e,t),this.scissor.set(0,0,e,t)}clone(){return new this.constructor().copy(this)}copy(e){this.width=e.width,this.height=e.height,this.depth=e.depth,this.scissor.copy(e.scissor),this.scissorTest=e.scissorTest,this.viewport.copy(e.viewport),this.textures.length=0;for(let i=0,s=e.textures.length;i<s;i++)this.textures[i]=e.textures[i].clone(),this.textures[i].isRenderTargetTexture=!0;const t=Object.assign({},e.texture.image);return this.texture.source=new kf(t),this.depthBuffer=e.depthBuffer,this.stencilBuffer=e.stencilBuffer,this.resolveDepthBuffer=e.resolveDepthBuffer,this.resolveStencilBuffer=e.resolveStencilBuffer,e.depthTexture!==null&&(this.depthTexture=e.depthTexture.clone()),this.samples=e.samples,this}dispose(){this.dispatchEvent({type:"dispose"})}}class _i extends Up{constructor(e=1,t=1,i={}){super(e,t,i),this.isWebGLRenderTarget=!0}}class Hf extends Pt{constructor(e=null,t=1,i=1,s=1){super(null),this.isDataArrayTexture=!0,this.image={data:e,width:t,height:i,depth:s},this.magFilter=Et,this.minFilter=Et,this.wrapR=wn,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1,this.layerUpdates=new Set}addLayerUpdate(e){this.layerUpdates.add(e)}clearLayerUpdates(){this.layerUpdates.clear()}}class Np extends Pt{constructor(e=null,t=1,i=1,s=1){super(null),this.isData3DTexture=!0,this.image={data:e,width:t,height:i,depth:s},this.magFilter=Et,this.minFilter=Et,this.wrapR=wn,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}}class Ls{constructor(e=0,t=0,i=0,s=1){this.isQuaternion=!0,this._x=e,this._y=t,this._z=i,this._w=s}static slerpFlat(e,t,i,s,r,o,a){let c=i[s+0],l=i[s+1],u=i[s+2],f=i[s+3];const d=r[o+0],m=r[o+1],g=r[o+2],_=r[o+3];if(a===0){e[t+0]=c,e[t+1]=l,e[t+2]=u,e[t+3]=f;return}if(a===1){e[t+0]=d,e[t+1]=m,e[t+2]=g,e[t+3]=_;return}if(f!==_||c!==d||l!==m||u!==g){let h=1-a;const p=c*d+l*m+u*g+f*_,y=p>=0?1:-1,x=1-p*p;if(x>Number.EPSILON){const C=Math.sqrt(x),w=Math.atan2(C,p*y);h=Math.sin(h*w)/C,a=Math.sin(a*w)/C}const b=a*y;if(c=c*h+d*b,l=l*h+m*b,u=u*h+g*b,f=f*h+_*b,h===1-a){const C=1/Math.sqrt(c*c+l*l+u*u+f*f);c*=C,l*=C,u*=C,f*=C}}e[t]=c,e[t+1]=l,e[t+2]=u,e[t+3]=f}static multiplyQuaternionsFlat(e,t,i,s,r,o){const a=i[s],c=i[s+1],l=i[s+2],u=i[s+3],f=r[o],d=r[o+1],m=r[o+2],g=r[o+3];return e[t]=a*g+u*f+c*m-l*d,e[t+1]=c*g+u*d+l*f-a*m,e[t+2]=l*g+u*m+a*d-c*f,e[t+3]=u*g-a*f-c*d-l*m,e}get x(){return this._x}set x(e){this._x=e,this._onChangeCallback()}get y(){return this._y}set y(e){this._y=e,this._onChangeCallback()}get z(){return this._z}set z(e){this._z=e,this._onChangeCallback()}get w(){return this._w}set w(e){this._w=e,this._onChangeCallback()}set(e,t,i,s){return this._x=e,this._y=t,this._z=i,this._w=s,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._w)}copy(e){return this._x=e.x,this._y=e.y,this._z=e.z,this._w=e.w,this._onChangeCallback(),this}setFromEuler(e,t=!0){const i=e._x,s=e._y,r=e._z,o=e._order,a=Math.cos,c=Math.sin,l=a(i/2),u=a(s/2),f=a(r/2),d=c(i/2),m=c(s/2),g=c(r/2);switch(o){case"XYZ":this._x=d*u*f+l*m*g,this._y=l*m*f-d*u*g,this._z=l*u*g+d*m*f,this._w=l*u*f-d*m*g;break;case"YXZ":this._x=d*u*f+l*m*g,this._y=l*m*f-d*u*g,this._z=l*u*g-d*m*f,this._w=l*u*f+d*m*g;break;case"ZXY":this._x=d*u*f-l*m*g,this._y=l*m*f+d*u*g,this._z=l*u*g+d*m*f,this._w=l*u*f-d*m*g;break;case"ZYX":this._x=d*u*f-l*m*g,this._y=l*m*f+d*u*g,this._z=l*u*g-d*m*f,this._w=l*u*f+d*m*g;break;case"YZX":this._x=d*u*f+l*m*g,this._y=l*m*f+d*u*g,this._z=l*u*g-d*m*f,this._w=l*u*f-d*m*g;break;case"XZY":this._x=d*u*f-l*m*g,this._y=l*m*f-d*u*g,this._z=l*u*g+d*m*f,this._w=l*u*f+d*m*g;break;default:console.warn("THREE.Quaternion: .setFromEuler() encountered an unknown order: "+o)}return t===!0&&this._onChangeCallback(),this}setFromAxisAngle(e,t){const i=t/2,s=Math.sin(i);return this._x=e.x*s,this._y=e.y*s,this._z=e.z*s,this._w=Math.cos(i),this._onChangeCallback(),this}setFromRotationMatrix(e){const t=e.elements,i=t[0],s=t[4],r=t[8],o=t[1],a=t[5],c=t[9],l=t[2],u=t[6],f=t[10],d=i+a+f;if(d>0){const m=.5/Math.sqrt(d+1);this._w=.25/m,this._x=(u-c)*m,this._y=(r-l)*m,this._z=(o-s)*m}else if(i>a&&i>f){const m=2*Math.sqrt(1+i-a-f);this._w=(u-c)/m,this._x=.25*m,this._y=(s+o)/m,this._z=(r+l)/m}else if(a>f){const m=2*Math.sqrt(1+a-i-f);this._w=(r-l)/m,this._x=(s+o)/m,this._y=.25*m,this._z=(c+u)/m}else{const m=2*Math.sqrt(1+f-i-a);this._w=(o-s)/m,this._x=(r+l)/m,this._y=(c+u)/m,this._z=.25*m}return this._onChangeCallback(),this}setFromUnitVectors(e,t){let i=e.dot(t)+1;return i<Number.EPSILON?(i=0,Math.abs(e.x)>Math.abs(e.z)?(this._x=-e.y,this._y=e.x,this._z=0,this._w=i):(this._x=0,this._y=-e.z,this._z=e.y,this._w=i)):(this._x=e.y*t.z-e.z*t.y,this._y=e.z*t.x-e.x*t.z,this._z=e.x*t.y-e.y*t.x,this._w=i),this.normalize()}angleTo(e){return 2*Math.acos(Math.abs(Ot(this.dot(e),-1,1)))}rotateTowards(e,t){const i=this.angleTo(e);if(i===0)return this;const s=Math.min(1,t/i);return this.slerp(e,s),this}identity(){return this.set(0,0,0,1)}invert(){return this.conjugate()}conjugate(){return this._x*=-1,this._y*=-1,this._z*=-1,this._onChangeCallback(),this}dot(e){return this._x*e._x+this._y*e._y+this._z*e._z+this._w*e._w}lengthSq(){return this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w}length(){return Math.sqrt(this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w)}normalize(){let e=this.length();return e===0?(this._x=0,this._y=0,this._z=0,this._w=1):(e=1/e,this._x=this._x*e,this._y=this._y*e,this._z=this._z*e,this._w=this._w*e),this._onChangeCallback(),this}multiply(e){return this.multiplyQuaternions(this,e)}premultiply(e){return this.multiplyQuaternions(e,this)}multiplyQuaternions(e,t){const i=e._x,s=e._y,r=e._z,o=e._w,a=t._x,c=t._y,l=t._z,u=t._w;return this._x=i*u+o*a+s*l-r*c,this._y=s*u+o*c+r*a-i*l,this._z=r*u+o*l+i*c-s*a,this._w=o*u-i*a-s*c-r*l,this._onChangeCallback(),this}slerp(e,t){if(t===0)return this;if(t===1)return this.copy(e);const i=this._x,s=this._y,r=this._z,o=this._w;let a=o*e._w+i*e._x+s*e._y+r*e._z;if(a<0?(this._w=-e._w,this._x=-e._x,this._y=-e._y,this._z=-e._z,a=-a):this.copy(e),a>=1)return this._w=o,this._x=i,this._y=s,this._z=r,this;const c=1-a*a;if(c<=Number.EPSILON){const m=1-t;return this._w=m*o+t*this._w,this._x=m*i+t*this._x,this._y=m*s+t*this._y,this._z=m*r+t*this._z,this.normalize(),this}const l=Math.sqrt(c),u=Math.atan2(l,a),f=Math.sin((1-t)*u)/l,d=Math.sin(t*u)/l;return this._w=o*f+this._w*d,this._x=i*f+this._x*d,this._y=s*f+this._y*d,this._z=r*f+this._z*d,this._onChangeCallback(),this}slerpQuaternions(e,t,i){return this.copy(e).slerp(t,i)}random(){const e=2*Math.PI*Math.random(),t=2*Math.PI*Math.random(),i=Math.random(),s=Math.sqrt(1-i),r=Math.sqrt(i);return this.set(s*Math.sin(e),s*Math.cos(e),r*Math.sin(t),r*Math.cos(t))}equals(e){return e._x===this._x&&e._y===this._y&&e._z===this._z&&e._w===this._w}fromArray(e,t=0){return this._x=e[t],this._y=e[t+1],this._z=e[t+2],this._w=e[t+3],this._onChangeCallback(),this}toArray(e=[],t=0){return e[t]=this._x,e[t+1]=this._y,e[t+2]=this._z,e[t+3]=this._w,e}fromBufferAttribute(e,t){return this._x=e.getX(t),this._y=e.getY(t),this._z=e.getZ(t),this._w=e.getW(t),this._onChangeCallback(),this}toJSON(){return this.toArray()}_onChange(e){return this._onChangeCallback=e,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._w}}class z{constructor(e=0,t=0,i=0){z.prototype.isVector3=!0,this.x=e,this.y=t,this.z=i}set(e,t,i){return i===void 0&&(i=this.z),this.x=e,this.y=t,this.z=i,this}setScalar(e){return this.x=e,this.y=e,this.z=e,this}setX(e){return this.x=e,this}setY(e){return this.y=e,this}setZ(e){return this.z=e,this}setComponent(e,t){switch(e){case 0:this.x=t;break;case 1:this.y=t;break;case 2:this.z=t;break;default:throw new Error("index is out of range: "+e)}return this}getComponent(e){switch(e){case 0:return this.x;case 1:return this.y;case 2:return this.z;default:throw new Error("index is out of range: "+e)}}clone(){return new this.constructor(this.x,this.y,this.z)}copy(e){return this.x=e.x,this.y=e.y,this.z=e.z,this}add(e){return this.x+=e.x,this.y+=e.y,this.z+=e.z,this}addScalar(e){return this.x+=e,this.y+=e,this.z+=e,this}addVectors(e,t){return this.x=e.x+t.x,this.y=e.y+t.y,this.z=e.z+t.z,this}addScaledVector(e,t){return this.x+=e.x*t,this.y+=e.y*t,this.z+=e.z*t,this}sub(e){return this.x-=e.x,this.y-=e.y,this.z-=e.z,this}subScalar(e){return this.x-=e,this.y-=e,this.z-=e,this}subVectors(e,t){return this.x=e.x-t.x,this.y=e.y-t.y,this.z=e.z-t.z,this}multiply(e){return this.x*=e.x,this.y*=e.y,this.z*=e.z,this}multiplyScalar(e){return this.x*=e,this.y*=e,this.z*=e,this}multiplyVectors(e,t){return this.x=e.x*t.x,this.y=e.y*t.y,this.z=e.z*t.z,this}applyEuler(e){return this.applyQuaternion(gl.setFromEuler(e))}applyAxisAngle(e,t){return this.applyQuaternion(gl.setFromAxisAngle(e,t))}applyMatrix3(e){const t=this.x,i=this.y,s=this.z,r=e.elements;return this.x=r[0]*t+r[3]*i+r[6]*s,this.y=r[1]*t+r[4]*i+r[7]*s,this.z=r[2]*t+r[5]*i+r[8]*s,this}applyNormalMatrix(e){return this.applyMatrix3(e).normalize()}applyMatrix4(e){const t=this.x,i=this.y,s=this.z,r=e.elements,o=1/(r[3]*t+r[7]*i+r[11]*s+r[15]);return this.x=(r[0]*t+r[4]*i+r[8]*s+r[12])*o,this.y=(r[1]*t+r[5]*i+r[9]*s+r[13])*o,this.z=(r[2]*t+r[6]*i+r[10]*s+r[14])*o,this}applyQuaternion(e){const t=this.x,i=this.y,s=this.z,r=e.x,o=e.y,a=e.z,c=e.w,l=2*(o*s-a*i),u=2*(a*t-r*s),f=2*(r*i-o*t);return this.x=t+c*l+o*f-a*u,this.y=i+c*u+a*l-r*f,this.z=s+c*f+r*u-o*l,this}project(e){return this.applyMatrix4(e.matrixWorldInverse).applyMatrix4(e.projectionMatrix)}unproject(e){return this.applyMatrix4(e.projectionMatrixInverse).applyMatrix4(e.matrixWorld)}transformDirection(e){const t=this.x,i=this.y,s=this.z,r=e.elements;return this.x=r[0]*t+r[4]*i+r[8]*s,this.y=r[1]*t+r[5]*i+r[9]*s,this.z=r[2]*t+r[6]*i+r[10]*s,this.normalize()}divide(e){return this.x/=e.x,this.y/=e.y,this.z/=e.z,this}divideScalar(e){return this.multiplyScalar(1/e)}min(e){return this.x=Math.min(this.x,e.x),this.y=Math.min(this.y,e.y),this.z=Math.min(this.z,e.z),this}max(e){return this.x=Math.max(this.x,e.x),this.y=Math.max(this.y,e.y),this.z=Math.max(this.z,e.z),this}clamp(e,t){return this.x=Math.max(e.x,Math.min(t.x,this.x)),this.y=Math.max(e.y,Math.min(t.y,this.y)),this.z=Math.max(e.z,Math.min(t.z,this.z)),this}clampScalar(e,t){return this.x=Math.max(e,Math.min(t,this.x)),this.y=Math.max(e,Math.min(t,this.y)),this.z=Math.max(e,Math.min(t,this.z)),this}clampLength(e,t){const i=this.length();return this.divideScalar(i||1).multiplyScalar(Math.max(e,Math.min(t,i)))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this}dot(e){return this.x*e.x+this.y*e.y+this.z*e.z}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)}normalize(){return this.divideScalar(this.length()||1)}setLength(e){return this.normalize().multiplyScalar(e)}lerp(e,t){return this.x+=(e.x-this.x)*t,this.y+=(e.y-this.y)*t,this.z+=(e.z-this.z)*t,this}lerpVectors(e,t,i){return this.x=e.x+(t.x-e.x)*i,this.y=e.y+(t.y-e.y)*i,this.z=e.z+(t.z-e.z)*i,this}cross(e){return this.crossVectors(this,e)}crossVectors(e,t){const i=e.x,s=e.y,r=e.z,o=t.x,a=t.y,c=t.z;return this.x=s*c-r*a,this.y=r*o-i*c,this.z=i*a-s*o,this}projectOnVector(e){const t=e.lengthSq();if(t===0)return this.set(0,0,0);const i=e.dot(this)/t;return this.copy(e).multiplyScalar(i)}projectOnPlane(e){return ko.copy(this).projectOnVector(e),this.sub(ko)}reflect(e){return this.sub(ko.copy(e).multiplyScalar(2*this.dot(e)))}angleTo(e){const t=Math.sqrt(this.lengthSq()*e.lengthSq());if(t===0)return Math.PI/2;const i=this.dot(e)/t;return Math.acos(Ot(i,-1,1))}distanceTo(e){return Math.sqrt(this.distanceToSquared(e))}distanceToSquared(e){const t=this.x-e.x,i=this.y-e.y,s=this.z-e.z;return t*t+i*i+s*s}manhattanDistanceTo(e){return Math.abs(this.x-e.x)+Math.abs(this.y-e.y)+Math.abs(this.z-e.z)}setFromSpherical(e){return this.setFromSphericalCoords(e.radius,e.phi,e.theta)}setFromSphericalCoords(e,t,i){const s=Math.sin(t)*e;return this.x=s*Math.sin(i),this.y=Math.cos(t)*e,this.z=s*Math.cos(i),this}setFromCylindrical(e){return this.setFromCylindricalCoords(e.radius,e.theta,e.y)}setFromCylindricalCoords(e,t,i){return this.x=e*Math.sin(t),this.y=i,this.z=e*Math.cos(t),this}setFromMatrixPosition(e){const t=e.elements;return this.x=t[12],this.y=t[13],this.z=t[14],this}setFromMatrixScale(e){const t=this.setFromMatrixColumn(e,0).length(),i=this.setFromMatrixColumn(e,1).length(),s=this.setFromMatrixColumn(e,2).length();return this.x=t,this.y=i,this.z=s,this}setFromMatrixColumn(e,t){return this.fromArray(e.elements,t*4)}setFromMatrix3Column(e,t){return this.fromArray(e.elements,t*3)}setFromEuler(e){return this.x=e._x,this.y=e._y,this.z=e._z,this}setFromColor(e){return this.x=e.r,this.y=e.g,this.z=e.b,this}equals(e){return e.x===this.x&&e.y===this.y&&e.z===this.z}fromArray(e,t=0){return this.x=e[t],this.y=e[t+1],this.z=e[t+2],this}toArray(e=[],t=0){return e[t]=this.x,e[t+1]=this.y,e[t+2]=this.z,e}fromBufferAttribute(e,t){return this.x=e.getX(t),this.y=e.getY(t),this.z=e.getZ(t),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this}randomDirection(){const e=Math.random()*Math.PI*2,t=Math.random()*2-1,i=Math.sqrt(1-t*t);return this.x=i*Math.cos(e),this.y=t,this.z=i*Math.sin(e),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z}}const ko=new z,gl=new Ls;class Us{constructor(e=new z(1/0,1/0,1/0),t=new z(-1/0,-1/0,-1/0)){this.isBox3=!0,this.min=e,this.max=t}set(e,t){return this.min.copy(e),this.max.copy(t),this}setFromArray(e){this.makeEmpty();for(let t=0,i=e.length;t<i;t+=3)this.expandByPoint(en.fromArray(e,t));return this}setFromBufferAttribute(e){this.makeEmpty();for(let t=0,i=e.count;t<i;t++)this.expandByPoint(en.fromBufferAttribute(e,t));return this}setFromPoints(e){this.makeEmpty();for(let t=0,i=e.length;t<i;t++)this.expandByPoint(e[t]);return this}setFromCenterAndSize(e,t){const i=en.copy(t).multiplyScalar(.5);return this.min.copy(e).sub(i),this.max.copy(e).add(i),this}setFromObject(e,t=!1){return this.makeEmpty(),this.expandByObject(e,t)}clone(){return new this.constructor().copy(this)}copy(e){return this.min.copy(e.min),this.max.copy(e.max),this}makeEmpty(){return this.min.x=this.min.y=this.min.z=1/0,this.max.x=this.max.y=this.max.z=-1/0,this}isEmpty(){return this.max.x<this.min.x||this.max.y<this.min.y||this.max.z<this.min.z}getCenter(e){return this.isEmpty()?e.set(0,0,0):e.addVectors(this.min,this.max).multiplyScalar(.5)}getSize(e){return this.isEmpty()?e.set(0,0,0):e.subVectors(this.max,this.min)}expandByPoint(e){return this.min.min(e),this.max.max(e),this}expandByVector(e){return this.min.sub(e),this.max.add(e),this}expandByScalar(e){return this.min.addScalar(-e),this.max.addScalar(e),this}expandByObject(e,t=!1){e.updateWorldMatrix(!1,!1);const i=e.geometry;if(i!==void 0){const r=i.getAttribute("position");if(t===!0&&r!==void 0&&e.isInstancedMesh!==!0)for(let o=0,a=r.count;o<a;o++)e.isMesh===!0?e.getVertexPosition(o,en):en.fromBufferAttribute(r,o),en.applyMatrix4(e.matrixWorld),this.expandByPoint(en);else e.boundingBox!==void 0?(e.boundingBox===null&&e.computeBoundingBox(),Ys.copy(e.boundingBox)):(i.boundingBox===null&&i.computeBoundingBox(),Ys.copy(i.boundingBox)),Ys.applyMatrix4(e.matrixWorld),this.union(Ys)}const s=e.children;for(let r=0,o=s.length;r<o;r++)this.expandByObject(s[r],t);return this}containsPoint(e){return e.x>=this.min.x&&e.x<=this.max.x&&e.y>=this.min.y&&e.y<=this.max.y&&e.z>=this.min.z&&e.z<=this.max.z}containsBox(e){return this.min.x<=e.min.x&&e.max.x<=this.max.x&&this.min.y<=e.min.y&&e.max.y<=this.max.y&&this.min.z<=e.min.z&&e.max.z<=this.max.z}getParameter(e,t){return t.set((e.x-this.min.x)/(this.max.x-this.min.x),(e.y-this.min.y)/(this.max.y-this.min.y),(e.z-this.min.z)/(this.max.z-this.min.z))}intersectsBox(e){return e.max.x>=this.min.x&&e.min.x<=this.max.x&&e.max.y>=this.min.y&&e.min.y<=this.max.y&&e.max.z>=this.min.z&&e.min.z<=this.max.z}intersectsSphere(e){return this.clampPoint(e.center,en),en.distanceToSquared(e.center)<=e.radius*e.radius}intersectsPlane(e){let t,i;return e.normal.x>0?(t=e.normal.x*this.min.x,i=e.normal.x*this.max.x):(t=e.normal.x*this.max.x,i=e.normal.x*this.min.x),e.normal.y>0?(t+=e.normal.y*this.min.y,i+=e.normal.y*this.max.y):(t+=e.normal.y*this.max.y,i+=e.normal.y*this.min.y),e.normal.z>0?(t+=e.normal.z*this.min.z,i+=e.normal.z*this.max.z):(t+=e.normal.z*this.max.z,i+=e.normal.z*this.min.z),t<=-e.constant&&i>=-e.constant}intersectsTriangle(e){if(this.isEmpty())return!1;this.getCenter(cs),$s.subVectors(this.max,cs),bi.subVectors(e.a,cs),Ti.subVectors(e.b,cs),Ai.subVectors(e.c,cs),Un.subVectors(Ti,bi),Nn.subVectors(Ai,Ti),ii.subVectors(bi,Ai);let t=[0,-Un.z,Un.y,0,-Nn.z,Nn.y,0,-ii.z,ii.y,Un.z,0,-Un.x,Nn.z,0,-Nn.x,ii.z,0,-ii.x,-Un.y,Un.x,0,-Nn.y,Nn.x,0,-ii.y,ii.x,0];return!Ho(t,bi,Ti,Ai,$s)||(t=[1,0,0,0,1,0,0,0,1],!Ho(t,bi,Ti,Ai,$s))?!1:(qs.crossVectors(Un,Nn),t=[qs.x,qs.y,qs.z],Ho(t,bi,Ti,Ai,$s))}clampPoint(e,t){return t.copy(e).clamp(this.min,this.max)}distanceToPoint(e){return this.clampPoint(e,en).distanceTo(e)}getBoundingSphere(e){return this.isEmpty()?e.makeEmpty():(this.getCenter(e.center),e.radius=this.getSize(en).length()*.5),e}intersect(e){return this.min.max(e.min),this.max.min(e.max),this.isEmpty()&&this.makeEmpty(),this}union(e){return this.min.min(e.min),this.max.max(e.max),this}applyMatrix4(e){return this.isEmpty()?this:(vn[0].set(this.min.x,this.min.y,this.min.z).applyMatrix4(e),vn[1].set(this.min.x,this.min.y,this.max.z).applyMatrix4(e),vn[2].set(this.min.x,this.max.y,this.min.z).applyMatrix4(e),vn[3].set(this.min.x,this.max.y,this.max.z).applyMatrix4(e),vn[4].set(this.max.x,this.min.y,this.min.z).applyMatrix4(e),vn[5].set(this.max.x,this.min.y,this.max.z).applyMatrix4(e),vn[6].set(this.max.x,this.max.y,this.min.z).applyMatrix4(e),vn[7].set(this.max.x,this.max.y,this.max.z).applyMatrix4(e),this.setFromPoints(vn),this)}translate(e){return this.min.add(e),this.max.add(e),this}equals(e){return e.min.equals(this.min)&&e.max.equals(this.max)}}const vn=[new z,new z,new z,new z,new z,new z,new z,new z],en=new z,Ys=new Us,bi=new z,Ti=new z,Ai=new z,Un=new z,Nn=new z,ii=new z,cs=new z,$s=new z,qs=new z,si=new z;function Ho(n,e,t,i,s){for(let r=0,o=n.length-3;r<=o;r+=3){si.fromArray(n,r);const a=s.x*Math.abs(si.x)+s.y*Math.abs(si.y)+s.z*Math.abs(si.z),c=e.dot(si),l=t.dot(si),u=i.dot(si);if(Math.max(-Math.max(c,l,u),Math.min(c,l,u))>a)return!1}return!0}const Op=new Us,ls=new z,zo=new z;class uo{constructor(e=new z,t=-1){this.isSphere=!0,this.center=e,this.radius=t}set(e,t){return this.center.copy(e),this.radius=t,this}setFromPoints(e,t){const i=this.center;t!==void 0?i.copy(t):Op.setFromPoints(e).getCenter(i);let s=0;for(let r=0,o=e.length;r<o;r++)s=Math.max(s,i.distanceToSquared(e[r]));return this.radius=Math.sqrt(s),this}copy(e){return this.center.copy(e.center),this.radius=e.radius,this}isEmpty(){return this.radius<0}makeEmpty(){return this.center.set(0,0,0),this.radius=-1,this}containsPoint(e){return e.distanceToSquared(this.center)<=this.radius*this.radius}distanceToPoint(e){return e.distanceTo(this.center)-this.radius}intersectsSphere(e){const t=this.radius+e.radius;return e.center.distanceToSquared(this.center)<=t*t}intersectsBox(e){return e.intersectsSphere(this)}intersectsPlane(e){return Math.abs(e.distanceToPoint(this.center))<=this.radius}clampPoint(e,t){const i=this.center.distanceToSquared(e);return t.copy(e),i>this.radius*this.radius&&(t.sub(this.center).normalize(),t.multiplyScalar(this.radius).add(this.center)),t}getBoundingBox(e){return this.isEmpty()?(e.makeEmpty(),e):(e.set(this.center,this.center),e.expandByScalar(this.radius),e)}applyMatrix4(e){return this.center.applyMatrix4(e),this.radius=this.radius*e.getMaxScaleOnAxis(),this}translate(e){return this.center.add(e),this}expandByPoint(e){if(this.isEmpty())return this.center.copy(e),this.radius=0,this;ls.subVectors(e,this.center);const t=ls.lengthSq();if(t>this.radius*this.radius){const i=Math.sqrt(t),s=(i-this.radius)*.5;this.center.addScaledVector(ls,s/i),this.radius+=s}return this}union(e){return e.isEmpty()?this:this.isEmpty()?(this.copy(e),this):(this.center.equals(e.center)===!0?this.radius=Math.max(this.radius,e.radius):(zo.subVectors(e.center,this.center).setLength(e.radius),this.expandByPoint(ls.copy(e.center).add(zo)),this.expandByPoint(ls.copy(e.center).sub(zo))),this)}equals(e){return e.center.equals(this.center)&&e.radius===this.radius}clone(){return new this.constructor().copy(this)}}const xn=new z,Go=new z,Ks=new z,On=new z,Vo=new z,js=new z,Wo=new z;class zf{constructor(e=new z,t=new z(0,0,-1)){this.origin=e,this.direction=t}set(e,t){return this.origin.copy(e),this.direction.copy(t),this}copy(e){return this.origin.copy(e.origin),this.direction.copy(e.direction),this}at(e,t){return t.copy(this.origin).addScaledVector(this.direction,e)}lookAt(e){return this.direction.copy(e).sub(this.origin).normalize(),this}recast(e){return this.origin.copy(this.at(e,xn)),this}closestPointToPoint(e,t){t.subVectors(e,this.origin);const i=t.dot(this.direction);return i<0?t.copy(this.origin):t.copy(this.origin).addScaledVector(this.direction,i)}distanceToPoint(e){return Math.sqrt(this.distanceSqToPoint(e))}distanceSqToPoint(e){const t=xn.subVectors(e,this.origin).dot(this.direction);return t<0?this.origin.distanceToSquared(e):(xn.copy(this.origin).addScaledVector(this.direction,t),xn.distanceToSquared(e))}distanceSqToSegment(e,t,i,s){Go.copy(e).add(t).multiplyScalar(.5),Ks.copy(t).sub(e).normalize(),On.copy(this.origin).sub(Go);const r=e.distanceTo(t)*.5,o=-this.direction.dot(Ks),a=On.dot(this.direction),c=-On.dot(Ks),l=On.lengthSq(),u=Math.abs(1-o*o);let f,d,m,g;if(u>0)if(f=o*c-a,d=o*a-c,g=r*u,f>=0)if(d>=-g)if(d<=g){const _=1/u;f*=_,d*=_,m=f*(f+o*d+2*a)+d*(o*f+d+2*c)+l}else d=r,f=Math.max(0,-(o*d+a)),m=-f*f+d*(d+2*c)+l;else d=-r,f=Math.max(0,-(o*d+a)),m=-f*f+d*(d+2*c)+l;else d<=-g?(f=Math.max(0,-(-o*r+a)),d=f>0?-r:Math.min(Math.max(-r,-c),r),m=-f*f+d*(d+2*c)+l):d<=g?(f=0,d=Math.min(Math.max(-r,-c),r),m=d*(d+2*c)+l):(f=Math.max(0,-(o*r+a)),d=f>0?r:Math.min(Math.max(-r,-c),r),m=-f*f+d*(d+2*c)+l);else d=o>0?-r:r,f=Math.max(0,-(o*d+a)),m=-f*f+d*(d+2*c)+l;return i&&i.copy(this.origin).addScaledVector(this.direction,f),s&&s.copy(Go).addScaledVector(Ks,d),m}intersectSphere(e,t){xn.subVectors(e.center,this.origin);const i=xn.dot(this.direction),s=xn.dot(xn)-i*i,r=e.radius*e.radius;if(s>r)return null;const o=Math.sqrt(r-s),a=i-o,c=i+o;return c<0?null:a<0?this.at(c,t):this.at(a,t)}intersectsSphere(e){return this.distanceSqToPoint(e.center)<=e.radius*e.radius}distanceToPlane(e){const t=e.normal.dot(this.direction);if(t===0)return e.distanceToPoint(this.origin)===0?0:null;const i=-(this.origin.dot(e.normal)+e.constant)/t;return i>=0?i:null}intersectPlane(e,t){const i=this.distanceToPlane(e);return i===null?null:this.at(i,t)}intersectsPlane(e){const t=e.distanceToPoint(this.origin);return t===0||e.normal.dot(this.direction)*t<0}intersectBox(e,t){let i,s,r,o,a,c;const l=1/this.direction.x,u=1/this.direction.y,f=1/this.direction.z,d=this.origin;return l>=0?(i=(e.min.x-d.x)*l,s=(e.max.x-d.x)*l):(i=(e.max.x-d.x)*l,s=(e.min.x-d.x)*l),u>=0?(r=(e.min.y-d.y)*u,o=(e.max.y-d.y)*u):(r=(e.max.y-d.y)*u,o=(e.min.y-d.y)*u),i>o||r>s||((r>i||isNaN(i))&&(i=r),(o<s||isNaN(s))&&(s=o),f>=0?(a=(e.min.z-d.z)*f,c=(e.max.z-d.z)*f):(a=(e.max.z-d.z)*f,c=(e.min.z-d.z)*f),i>c||a>s)||((a>i||i!==i)&&(i=a),(c<s||s!==s)&&(s=c),s<0)?null:this.at(i>=0?i:s,t)}intersectsBox(e){return this.intersectBox(e,xn)!==null}intersectTriangle(e,t,i,s,r){Vo.subVectors(t,e),js.subVectors(i,e),Wo.crossVectors(Vo,js);let o=this.direction.dot(Wo),a;if(o>0){if(s)return null;a=1}else if(o<0)a=-1,o=-o;else return null;On.subVectors(this.origin,e);const c=a*this.direction.dot(js.crossVectors(On,js));if(c<0)return null;const l=a*this.direction.dot(Vo.cross(On));if(l<0||c+l>o)return null;const u=-a*On.dot(Wo);return u<0?null:this.at(u/o,r)}applyMatrix4(e){return this.origin.applyMatrix4(e),this.direction.transformDirection(e),this}equals(e){return e.origin.equals(this.origin)&&e.direction.equals(this.direction)}clone(){return new this.constructor().copy(this)}}class pt{constructor(e,t,i,s,r,o,a,c,l,u,f,d,m,g,_,h){pt.prototype.isMatrix4=!0,this.elements=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],e!==void 0&&this.set(e,t,i,s,r,o,a,c,l,u,f,d,m,g,_,h)}set(e,t,i,s,r,o,a,c,l,u,f,d,m,g,_,h){const p=this.elements;return p[0]=e,p[4]=t,p[8]=i,p[12]=s,p[1]=r,p[5]=o,p[9]=a,p[13]=c,p[2]=l,p[6]=u,p[10]=f,p[14]=d,p[3]=m,p[7]=g,p[11]=_,p[15]=h,this}identity(){return this.set(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1),this}clone(){return new pt().fromArray(this.elements)}copy(e){const t=this.elements,i=e.elements;return t[0]=i[0],t[1]=i[1],t[2]=i[2],t[3]=i[3],t[4]=i[4],t[5]=i[5],t[6]=i[6],t[7]=i[7],t[8]=i[8],t[9]=i[9],t[10]=i[10],t[11]=i[11],t[12]=i[12],t[13]=i[13],t[14]=i[14],t[15]=i[15],this}copyPosition(e){const t=this.elements,i=e.elements;return t[12]=i[12],t[13]=i[13],t[14]=i[14],this}setFromMatrix3(e){const t=e.elements;return this.set(t[0],t[3],t[6],0,t[1],t[4],t[7],0,t[2],t[5],t[8],0,0,0,0,1),this}extractBasis(e,t,i){return e.setFromMatrixColumn(this,0),t.setFromMatrixColumn(this,1),i.setFromMatrixColumn(this,2),this}makeBasis(e,t,i){return this.set(e.x,t.x,i.x,0,e.y,t.y,i.y,0,e.z,t.z,i.z,0,0,0,0,1),this}extractRotation(e){const t=this.elements,i=e.elements,s=1/wi.setFromMatrixColumn(e,0).length(),r=1/wi.setFromMatrixColumn(e,1).length(),o=1/wi.setFromMatrixColumn(e,2).length();return t[0]=i[0]*s,t[1]=i[1]*s,t[2]=i[2]*s,t[3]=0,t[4]=i[4]*r,t[5]=i[5]*r,t[6]=i[6]*r,t[7]=0,t[8]=i[8]*o,t[9]=i[9]*o,t[10]=i[10]*o,t[11]=0,t[12]=0,t[13]=0,t[14]=0,t[15]=1,this}makeRotationFromEuler(e){const t=this.elements,i=e.x,s=e.y,r=e.z,o=Math.cos(i),a=Math.sin(i),c=Math.cos(s),l=Math.sin(s),u=Math.cos(r),f=Math.sin(r);if(e.order==="XYZ"){const d=o*u,m=o*f,g=a*u,_=a*f;t[0]=c*u,t[4]=-c*f,t[8]=l,t[1]=m+g*l,t[5]=d-_*l,t[9]=-a*c,t[2]=_-d*l,t[6]=g+m*l,t[10]=o*c}else if(e.order==="YXZ"){const d=c*u,m=c*f,g=l*u,_=l*f;t[0]=d+_*a,t[4]=g*a-m,t[8]=o*l,t[1]=o*f,t[5]=o*u,t[9]=-a,t[2]=m*a-g,t[6]=_+d*a,t[10]=o*c}else if(e.order==="ZXY"){const d=c*u,m=c*f,g=l*u,_=l*f;t[0]=d-_*a,t[4]=-o*f,t[8]=g+m*a,t[1]=m+g*a,t[5]=o*u,t[9]=_-d*a,t[2]=-o*l,t[6]=a,t[10]=o*c}else if(e.order==="ZYX"){const d=o*u,m=o*f,g=a*u,_=a*f;t[0]=c*u,t[4]=g*l-m,t[8]=d*l+_,t[1]=c*f,t[5]=_*l+d,t[9]=m*l-g,t[2]=-l,t[6]=a*c,t[10]=o*c}else if(e.order==="YZX"){const d=o*c,m=o*l,g=a*c,_=a*l;t[0]=c*u,t[4]=_-d*f,t[8]=g*f+m,t[1]=f,t[5]=o*u,t[9]=-a*u,t[2]=-l*u,t[6]=m*f+g,t[10]=d-_*f}else if(e.order==="XZY"){const d=o*c,m=o*l,g=a*c,_=a*l;t[0]=c*u,t[4]=-f,t[8]=l*u,t[1]=d*f+_,t[5]=o*u,t[9]=m*f-g,t[2]=g*f-m,t[6]=a*u,t[10]=_*f+d}return t[3]=0,t[7]=0,t[11]=0,t[12]=0,t[13]=0,t[14]=0,t[15]=1,this}makeRotationFromQuaternion(e){return this.compose(Fp,e,Bp)}lookAt(e,t,i){const s=this.elements;return Wt.subVectors(e,t),Wt.lengthSq()===0&&(Wt.z=1),Wt.normalize(),Fn.crossVectors(i,Wt),Fn.lengthSq()===0&&(Math.abs(i.z)===1?Wt.x+=1e-4:Wt.z+=1e-4,Wt.normalize(),Fn.crossVectors(i,Wt)),Fn.normalize(),Zs.crossVectors(Wt,Fn),s[0]=Fn.x,s[4]=Zs.x,s[8]=Wt.x,s[1]=Fn.y,s[5]=Zs.y,s[9]=Wt.y,s[2]=Fn.z,s[6]=Zs.z,s[10]=Wt.z,this}multiply(e){return this.multiplyMatrices(this,e)}premultiply(e){return this.multiplyMatrices(e,this)}multiplyMatrices(e,t){const i=e.elements,s=t.elements,r=this.elements,o=i[0],a=i[4],c=i[8],l=i[12],u=i[1],f=i[5],d=i[9],m=i[13],g=i[2],_=i[6],h=i[10],p=i[14],y=i[3],x=i[7],b=i[11],C=i[15],w=s[0],T=s[4],R=s[8],$=s[12],v=s[1],M=s[5],G=s[9],P=s[13],O=s[2],B=s[6],F=s[10],W=s[14],N=s[3],J=s[7],se=s[11],ne=s[15];return r[0]=o*w+a*v+c*O+l*N,r[4]=o*T+a*M+c*B+l*J,r[8]=o*R+a*G+c*F+l*se,r[12]=o*$+a*P+c*W+l*ne,r[1]=u*w+f*v+d*O+m*N,r[5]=u*T+f*M+d*B+m*J,r[9]=u*R+f*G+d*F+m*se,r[13]=u*$+f*P+d*W+m*ne,r[2]=g*w+_*v+h*O+p*N,r[6]=g*T+_*M+h*B+p*J,r[10]=g*R+_*G+h*F+p*se,r[14]=g*$+_*P+h*W+p*ne,r[3]=y*w+x*v+b*O+C*N,r[7]=y*T+x*M+b*B+C*J,r[11]=y*R+x*G+b*F+C*se,r[15]=y*$+x*P+b*W+C*ne,this}multiplyScalar(e){const t=this.elements;return t[0]*=e,t[4]*=e,t[8]*=e,t[12]*=e,t[1]*=e,t[5]*=e,t[9]*=e,t[13]*=e,t[2]*=e,t[6]*=e,t[10]*=e,t[14]*=e,t[3]*=e,t[7]*=e,t[11]*=e,t[15]*=e,this}determinant(){const e=this.elements,t=e[0],i=e[4],s=e[8],r=e[12],o=e[1],a=e[5],c=e[9],l=e[13],u=e[2],f=e[6],d=e[10],m=e[14],g=e[3],_=e[7],h=e[11],p=e[15];return g*(+r*c*f-s*l*f-r*a*d+i*l*d+s*a*m-i*c*m)+_*(+t*c*m-t*l*d+r*o*d-s*o*m+s*l*u-r*c*u)+h*(+t*l*f-t*a*m-r*o*f+i*o*m+r*a*u-i*l*u)+p*(-s*a*u-t*c*f+t*a*d+s*o*f-i*o*d+i*c*u)}transpose(){const e=this.elements;let t;return t=e[1],e[1]=e[4],e[4]=t,t=e[2],e[2]=e[8],e[8]=t,t=e[6],e[6]=e[9],e[9]=t,t=e[3],e[3]=e[12],e[12]=t,t=e[7],e[7]=e[13],e[13]=t,t=e[11],e[11]=e[14],e[14]=t,this}setPosition(e,t,i){const s=this.elements;return e.isVector3?(s[12]=e.x,s[13]=e.y,s[14]=e.z):(s[12]=e,s[13]=t,s[14]=i),this}invert(){const e=this.elements,t=e[0],i=e[1],s=e[2],r=e[3],o=e[4],a=e[5],c=e[6],l=e[7],u=e[8],f=e[9],d=e[10],m=e[11],g=e[12],_=e[13],h=e[14],p=e[15],y=f*h*l-_*d*l+_*c*m-a*h*m-f*c*p+a*d*p,x=g*d*l-u*h*l-g*c*m+o*h*m+u*c*p-o*d*p,b=u*_*l-g*f*l+g*a*m-o*_*m-u*a*p+o*f*p,C=g*f*c-u*_*c-g*a*d+o*_*d+u*a*h-o*f*h,w=t*y+i*x+s*b+r*C;if(w===0)return this.set(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0);const T=1/w;return e[0]=y*T,e[1]=(_*d*r-f*h*r-_*s*m+i*h*m+f*s*p-i*d*p)*T,e[2]=(a*h*r-_*c*r+_*s*l-i*h*l-a*s*p+i*c*p)*T,e[3]=(f*c*r-a*d*r-f*s*l+i*d*l+a*s*m-i*c*m)*T,e[4]=x*T,e[5]=(u*h*r-g*d*r+g*s*m-t*h*m-u*s*p+t*d*p)*T,e[6]=(g*c*r-o*h*r-g*s*l+t*h*l+o*s*p-t*c*p)*T,e[7]=(o*d*r-u*c*r+u*s*l-t*d*l-o*s*m+t*c*m)*T,e[8]=b*T,e[9]=(g*f*r-u*_*r-g*i*m+t*_*m+u*i*p-t*f*p)*T,e[10]=(o*_*r-g*a*r+g*i*l-t*_*l-o*i*p+t*a*p)*T,e[11]=(u*a*r-o*f*r-u*i*l+t*f*l+o*i*m-t*a*m)*T,e[12]=C*T,e[13]=(u*_*s-g*f*s+g*i*d-t*_*d-u*i*h+t*f*h)*T,e[14]=(g*a*s-o*_*s-g*i*c+t*_*c+o*i*h-t*a*h)*T,e[15]=(o*f*s-u*a*s+u*i*c-t*f*c-o*i*d+t*a*d)*T,this}scale(e){const t=this.elements,i=e.x,s=e.y,r=e.z;return t[0]*=i,t[4]*=s,t[8]*=r,t[1]*=i,t[5]*=s,t[9]*=r,t[2]*=i,t[6]*=s,t[10]*=r,t[3]*=i,t[7]*=s,t[11]*=r,this}getMaxScaleOnAxis(){const e=this.elements,t=e[0]*e[0]+e[1]*e[1]+e[2]*e[2],i=e[4]*e[4]+e[5]*e[5]+e[6]*e[6],s=e[8]*e[8]+e[9]*e[9]+e[10]*e[10];return Math.sqrt(Math.max(t,i,s))}makeTranslation(e,t,i){return e.isVector3?this.set(1,0,0,e.x,0,1,0,e.y,0,0,1,e.z,0,0,0,1):this.set(1,0,0,e,0,1,0,t,0,0,1,i,0,0,0,1),this}makeRotationX(e){const t=Math.cos(e),i=Math.sin(e);return this.set(1,0,0,0,0,t,-i,0,0,i,t,0,0,0,0,1),this}makeRotationY(e){const t=Math.cos(e),i=Math.sin(e);return this.set(t,0,i,0,0,1,0,0,-i,0,t,0,0,0,0,1),this}makeRotationZ(e){const t=Math.cos(e),i=Math.sin(e);return this.set(t,-i,0,0,i,t,0,0,0,0,1,0,0,0,0,1),this}makeRotationAxis(e,t){const i=Math.cos(t),s=Math.sin(t),r=1-i,o=e.x,a=e.y,c=e.z,l=r*o,u=r*a;return this.set(l*o+i,l*a-s*c,l*c+s*a,0,l*a+s*c,u*a+i,u*c-s*o,0,l*c-s*a,u*c+s*o,r*c*c+i,0,0,0,0,1),this}makeScale(e,t,i){return this.set(e,0,0,0,0,t,0,0,0,0,i,0,0,0,0,1),this}makeShear(e,t,i,s,r,o){return this.set(1,i,r,0,e,1,o,0,t,s,1,0,0,0,0,1),this}compose(e,t,i){const s=this.elements,r=t._x,o=t._y,a=t._z,c=t._w,l=r+r,u=o+o,f=a+a,d=r*l,m=r*u,g=r*f,_=o*u,h=o*f,p=a*f,y=c*l,x=c*u,b=c*f,C=i.x,w=i.y,T=i.z;return s[0]=(1-(_+p))*C,s[1]=(m+b)*C,s[2]=(g-x)*C,s[3]=0,s[4]=(m-b)*w,s[5]=(1-(d+p))*w,s[6]=(h+y)*w,s[7]=0,s[8]=(g+x)*T,s[9]=(h-y)*T,s[10]=(1-(d+_))*T,s[11]=0,s[12]=e.x,s[13]=e.y,s[14]=e.z,s[15]=1,this}decompose(e,t,i){const s=this.elements;let r=wi.set(s[0],s[1],s[2]).length();const o=wi.set(s[4],s[5],s[6]).length(),a=wi.set(s[8],s[9],s[10]).length();this.determinant()<0&&(r=-r),e.x=s[12],e.y=s[13],e.z=s[14],tn.copy(this);const l=1/r,u=1/o,f=1/a;return tn.elements[0]*=l,tn.elements[1]*=l,tn.elements[2]*=l,tn.elements[4]*=u,tn.elements[5]*=u,tn.elements[6]*=u,tn.elements[8]*=f,tn.elements[9]*=f,tn.elements[10]*=f,t.setFromRotationMatrix(tn),i.x=r,i.y=o,i.z=a,this}makePerspective(e,t,i,s,r,o,a=Rn){const c=this.elements,l=2*r/(t-e),u=2*r/(i-s),f=(t+e)/(t-e),d=(i+s)/(i-s);let m,g;if(a===Rn)m=-(o+r)/(o-r),g=-2*o*r/(o-r);else if(a===Gr)m=-o/(o-r),g=-o*r/(o-r);else throw new Error("THREE.Matrix4.makePerspective(): Invalid coordinate system: "+a);return c[0]=l,c[4]=0,c[8]=f,c[12]=0,c[1]=0,c[5]=u,c[9]=d,c[13]=0,c[2]=0,c[6]=0,c[10]=m,c[14]=g,c[3]=0,c[7]=0,c[11]=-1,c[15]=0,this}makeOrthographic(e,t,i,s,r,o,a=Rn){const c=this.elements,l=1/(t-e),u=1/(i-s),f=1/(o-r),d=(t+e)*l,m=(i+s)*u;let g,_;if(a===Rn)g=(o+r)*f,_=-2*f;else if(a===Gr)g=r*f,_=-1*f;else throw new Error("THREE.Matrix4.makeOrthographic(): Invalid coordinate system: "+a);return c[0]=2*l,c[4]=0,c[8]=0,c[12]=-d,c[1]=0,c[5]=2*u,c[9]=0,c[13]=-m,c[2]=0,c[6]=0,c[10]=_,c[14]=-g,c[3]=0,c[7]=0,c[11]=0,c[15]=1,this}equals(e){const t=this.elements,i=e.elements;for(let s=0;s<16;s++)if(t[s]!==i[s])return!1;return!0}fromArray(e,t=0){for(let i=0;i<16;i++)this.elements[i]=e[i+t];return this}toArray(e=[],t=0){const i=this.elements;return e[t]=i[0],e[t+1]=i[1],e[t+2]=i[2],e[t+3]=i[3],e[t+4]=i[4],e[t+5]=i[5],e[t+6]=i[6],e[t+7]=i[7],e[t+8]=i[8],e[t+9]=i[9],e[t+10]=i[10],e[t+11]=i[11],e[t+12]=i[12],e[t+13]=i[13],e[t+14]=i[14],e[t+15]=i[15],e}}const wi=new z,tn=new pt,Fp=new z(0,0,0),Bp=new z(1,1,1),Fn=new z,Zs=new z,Wt=new z,_l=new pt,vl=new Ls;class Dn{constructor(e=0,t=0,i=0,s=Dn.DEFAULT_ORDER){this.isEuler=!0,this._x=e,this._y=t,this._z=i,this._order=s}get x(){return this._x}set x(e){this._x=e,this._onChangeCallback()}get y(){return this._y}set y(e){this._y=e,this._onChangeCallback()}get z(){return this._z}set z(e){this._z=e,this._onChangeCallback()}get order(){return this._order}set order(e){this._order=e,this._onChangeCallback()}set(e,t,i,s=this._order){return this._x=e,this._y=t,this._z=i,this._order=s,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._order)}copy(e){return this._x=e._x,this._y=e._y,this._z=e._z,this._order=e._order,this._onChangeCallback(),this}setFromRotationMatrix(e,t=this._order,i=!0){const s=e.elements,r=s[0],o=s[4],a=s[8],c=s[1],l=s[5],u=s[9],f=s[2],d=s[6],m=s[10];switch(t){case"XYZ":this._y=Math.asin(Ot(a,-1,1)),Math.abs(a)<.9999999?(this._x=Math.atan2(-u,m),this._z=Math.atan2(-o,r)):(this._x=Math.atan2(d,l),this._z=0);break;case"YXZ":this._x=Math.asin(-Ot(u,-1,1)),Math.abs(u)<.9999999?(this._y=Math.atan2(a,m),this._z=Math.atan2(c,l)):(this._y=Math.atan2(-f,r),this._z=0);break;case"ZXY":this._x=Math.asin(Ot(d,-1,1)),Math.abs(d)<.9999999?(this._y=Math.atan2(-f,m),this._z=Math.atan2(-o,l)):(this._y=0,this._z=Math.atan2(c,r));break;case"ZYX":this._y=Math.asin(-Ot(f,-1,1)),Math.abs(f)<.9999999?(this._x=Math.atan2(d,m),this._z=Math.atan2(c,r)):(this._x=0,this._z=Math.atan2(-o,l));break;case"YZX":this._z=Math.asin(Ot(c,-1,1)),Math.abs(c)<.9999999?(this._x=Math.atan2(-u,l),this._y=Math.atan2(-f,r)):(this._x=0,this._y=Math.atan2(a,m));break;case"XZY":this._z=Math.asin(-Ot(o,-1,1)),Math.abs(o)<.9999999?(this._x=Math.atan2(d,l),this._y=Math.atan2(a,r)):(this._x=Math.atan2(-u,m),this._y=0);break;default:console.warn("THREE.Euler: .setFromRotationMatrix() encountered an unknown order: "+t)}return this._order=t,i===!0&&this._onChangeCallback(),this}setFromQuaternion(e,t,i){return _l.makeRotationFromQuaternion(e),this.setFromRotationMatrix(_l,t,i)}setFromVector3(e,t=this._order){return this.set(e.x,e.y,e.z,t)}reorder(e){return vl.setFromEuler(this),this.setFromQuaternion(vl,e)}equals(e){return e._x===this._x&&e._y===this._y&&e._z===this._z&&e._order===this._order}fromArray(e){return this._x=e[0],this._y=e[1],this._z=e[2],e[3]!==void 0&&(this._order=e[3]),this._onChangeCallback(),this}toArray(e=[],t=0){return e[t]=this._x,e[t+1]=this._y,e[t+2]=this._z,e[t+3]=this._order,e}_onChange(e){return this._onChangeCallback=e,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._order}}Dn.DEFAULT_ORDER="XYZ";class Gf{constructor(){this.mask=1}set(e){this.mask=(1<<e|0)>>>0}enable(e){this.mask|=1<<e|0}enableAll(){this.mask=-1}toggle(e){this.mask^=1<<e|0}disable(e){this.mask&=~(1<<e|0)}disableAll(){this.mask=0}test(e){return(this.mask&e.mask)!==0}isEnabled(e){return(this.mask&(1<<e|0))!==0}}let kp=0;const xl=new z,Ci=new Ls,yn=new pt,Js=new z,us=new z,Hp=new z,zp=new Ls,yl=new z(1,0,0),Sl=new z(0,1,0),Ml=new z(0,0,1),El={type:"added"},Gp={type:"removed"},Ri={type:"childadded",child:null},Xo={type:"childremoved",child:null};class kt extends ts{constructor(){super(),this.isObject3D=!0,Object.defineProperty(this,"id",{value:kp++}),this.uuid=Ds(),this.name="",this.type="Object3D",this.parent=null,this.children=[],this.up=kt.DEFAULT_UP.clone();const e=new z,t=new Dn,i=new Ls,s=new z(1,1,1);function r(){i.setFromEuler(t,!1)}function o(){t.setFromQuaternion(i,void 0,!1)}t._onChange(r),i._onChange(o),Object.defineProperties(this,{position:{configurable:!0,enumerable:!0,value:e},rotation:{configurable:!0,enumerable:!0,value:t},quaternion:{configurable:!0,enumerable:!0,value:i},scale:{configurable:!0,enumerable:!0,value:s},modelViewMatrix:{value:new pt},normalMatrix:{value:new Ne}}),this.matrix=new pt,this.matrixWorld=new pt,this.matrixAutoUpdate=kt.DEFAULT_MATRIX_AUTO_UPDATE,this.matrixWorldAutoUpdate=kt.DEFAULT_MATRIX_WORLD_AUTO_UPDATE,this.matrixWorldNeedsUpdate=!1,this.layers=new Gf,this.visible=!0,this.castShadow=!1,this.receiveShadow=!1,this.frustumCulled=!0,this.renderOrder=0,this.animations=[],this.userData={}}onBeforeShadow(){}onAfterShadow(){}onBeforeRender(){}onAfterRender(){}applyMatrix4(e){this.matrixAutoUpdate&&this.updateMatrix(),this.matrix.premultiply(e),this.matrix.decompose(this.position,this.quaternion,this.scale)}applyQuaternion(e){return this.quaternion.premultiply(e),this}setRotationFromAxisAngle(e,t){this.quaternion.setFromAxisAngle(e,t)}setRotationFromEuler(e){this.quaternion.setFromEuler(e,!0)}setRotationFromMatrix(e){this.quaternion.setFromRotationMatrix(e)}setRotationFromQuaternion(e){this.quaternion.copy(e)}rotateOnAxis(e,t){return Ci.setFromAxisAngle(e,t),this.quaternion.multiply(Ci),this}rotateOnWorldAxis(e,t){return Ci.setFromAxisAngle(e,t),this.quaternion.premultiply(Ci),this}rotateX(e){return this.rotateOnAxis(yl,e)}rotateY(e){return this.rotateOnAxis(Sl,e)}rotateZ(e){return this.rotateOnAxis(Ml,e)}translateOnAxis(e,t){return xl.copy(e).applyQuaternion(this.quaternion),this.position.add(xl.multiplyScalar(t)),this}translateX(e){return this.translateOnAxis(yl,e)}translateY(e){return this.translateOnAxis(Sl,e)}translateZ(e){return this.translateOnAxis(Ml,e)}localToWorld(e){return this.updateWorldMatrix(!0,!1),e.applyMatrix4(this.matrixWorld)}worldToLocal(e){return this.updateWorldMatrix(!0,!1),e.applyMatrix4(yn.copy(this.matrixWorld).invert())}lookAt(e,t,i){e.isVector3?Js.copy(e):Js.set(e,t,i);const s=this.parent;this.updateWorldMatrix(!0,!1),us.setFromMatrixPosition(this.matrixWorld),this.isCamera||this.isLight?yn.lookAt(us,Js,this.up):yn.lookAt(Js,us,this.up),this.quaternion.setFromRotationMatrix(yn),s&&(yn.extractRotation(s.matrixWorld),Ci.setFromRotationMatrix(yn),this.quaternion.premultiply(Ci.invert()))}add(e){if(arguments.length>1){for(let t=0;t<arguments.length;t++)this.add(arguments[t]);return this}return e===this?(console.error("THREE.Object3D.add: object can't be added as a child of itself.",e),this):(e&&e.isObject3D?(e.removeFromParent(),e.parent=this,this.children.push(e),e.dispatchEvent(El),Ri.child=e,this.dispatchEvent(Ri),Ri.child=null):console.error("THREE.Object3D.add: object not an instance of THREE.Object3D.",e),this)}remove(e){if(arguments.length>1){for(let i=0;i<arguments.length;i++)this.remove(arguments[i]);return this}const t=this.children.indexOf(e);return t!==-1&&(e.parent=null,this.children.splice(t,1),e.dispatchEvent(Gp),Xo.child=e,this.dispatchEvent(Xo),Xo.child=null),this}removeFromParent(){const e=this.parent;return e!==null&&e.remove(this),this}clear(){return this.remove(...this.children)}attach(e){return this.updateWorldMatrix(!0,!1),yn.copy(this.matrixWorld).invert(),e.parent!==null&&(e.parent.updateWorldMatrix(!0,!1),yn.multiply(e.parent.matrixWorld)),e.applyMatrix4(yn),e.removeFromParent(),e.parent=this,this.children.push(e),e.updateWorldMatrix(!1,!0),e.dispatchEvent(El),Ri.child=e,this.dispatchEvent(Ri),Ri.child=null,this}getObjectById(e){return this.getObjectByProperty("id",e)}getObjectByName(e){return this.getObjectByProperty("name",e)}getObjectByProperty(e,t){if(this[e]===t)return this;for(let i=0,s=this.children.length;i<s;i++){const o=this.children[i].getObjectByProperty(e,t);if(o!==void 0)return o}}getObjectsByProperty(e,t,i=[]){this[e]===t&&i.push(this);const s=this.children;for(let r=0,o=s.length;r<o;r++)s[r].getObjectsByProperty(e,t,i);return i}getWorldPosition(e){return this.updateWorldMatrix(!0,!1),e.setFromMatrixPosition(this.matrixWorld)}getWorldQuaternion(e){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(us,e,Hp),e}getWorldScale(e){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(us,zp,e),e}getWorldDirection(e){this.updateWorldMatrix(!0,!1);const t=this.matrixWorld.elements;return e.set(t[8],t[9],t[10]).normalize()}raycast(){}traverse(e){e(this);const t=this.children;for(let i=0,s=t.length;i<s;i++)t[i].traverse(e)}traverseVisible(e){if(this.visible===!1)return;e(this);const t=this.children;for(let i=0,s=t.length;i<s;i++)t[i].traverseVisible(e)}traverseAncestors(e){const t=this.parent;t!==null&&(e(t),t.traverseAncestors(e))}updateMatrix(){this.matrix.compose(this.position,this.quaternion,this.scale),this.matrixWorldNeedsUpdate=!0}updateMatrixWorld(e){this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||e)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,e=!0);const t=this.children;for(let i=0,s=t.length;i<s;i++)t[i].updateMatrixWorld(e)}updateWorldMatrix(e,t){const i=this.parent;if(e===!0&&i!==null&&i.updateWorldMatrix(!0,!1),this.matrixAutoUpdate&&this.updateMatrix(),this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),t===!0){const s=this.children;for(let r=0,o=s.length;r<o;r++)s[r].updateWorldMatrix(!1,!0)}}toJSON(e){const t=e===void 0||typeof e=="string",i={};t&&(e={geometries:{},materials:{},textures:{},images:{},shapes:{},skeletons:{},animations:{},nodes:{}},i.metadata={version:4.6,type:"Object",generator:"Object3D.toJSON"});const s={};s.uuid=this.uuid,s.type=this.type,this.name!==""&&(s.name=this.name),this.castShadow===!0&&(s.castShadow=!0),this.receiveShadow===!0&&(s.receiveShadow=!0),this.visible===!1&&(s.visible=!1),this.frustumCulled===!1&&(s.frustumCulled=!1),this.renderOrder!==0&&(s.renderOrder=this.renderOrder),Object.keys(this.userData).length>0&&(s.userData=this.userData),s.layers=this.layers.mask,s.matrix=this.matrix.toArray(),s.up=this.up.toArray(),this.matrixAutoUpdate===!1&&(s.matrixAutoUpdate=!1),this.isInstancedMesh&&(s.type="InstancedMesh",s.count=this.count,s.instanceMatrix=this.instanceMatrix.toJSON(),this.instanceColor!==null&&(s.instanceColor=this.instanceColor.toJSON())),this.isBatchedMesh&&(s.type="BatchedMesh",s.perObjectFrustumCulled=this.perObjectFrustumCulled,s.sortObjects=this.sortObjects,s.drawRanges=this._drawRanges,s.reservedRanges=this._reservedRanges,s.visibility=this._visibility,s.active=this._active,s.bounds=this._bounds.map(a=>({boxInitialized:a.boxInitialized,boxMin:a.box.min.toArray(),boxMax:a.box.max.toArray(),sphereInitialized:a.sphereInitialized,sphereRadius:a.sphere.radius,sphereCenter:a.sphere.center.toArray()})),s.maxInstanceCount=this._maxInstanceCount,s.maxVertexCount=this._maxVertexCount,s.maxIndexCount=this._maxIndexCount,s.geometryInitialized=this._geometryInitialized,s.geometryCount=this._geometryCount,s.matricesTexture=this._matricesTexture.toJSON(e),this._colorsTexture!==null&&(s.colorsTexture=this._colorsTexture.toJSON(e)),this.boundingSphere!==null&&(s.boundingSphere={center:s.boundingSphere.center.toArray(),radius:s.boundingSphere.radius}),this.boundingBox!==null&&(s.boundingBox={min:s.boundingBox.min.toArray(),max:s.boundingBox.max.toArray()}));function r(a,c){return a[c.uuid]===void 0&&(a[c.uuid]=c.toJSON(e)),c.uuid}if(this.isScene)this.background&&(this.background.isColor?s.background=this.background.toJSON():this.background.isTexture&&(s.background=this.background.toJSON(e).uuid)),this.environment&&this.environment.isTexture&&this.environment.isRenderTargetTexture!==!0&&(s.environment=this.environment.toJSON(e).uuid);else if(this.isMesh||this.isLine||this.isPoints){s.geometry=r(e.geometries,this.geometry);const a=this.geometry.parameters;if(a!==void 0&&a.shapes!==void 0){const c=a.shapes;if(Array.isArray(c))for(let l=0,u=c.length;l<u;l++){const f=c[l];r(e.shapes,f)}else r(e.shapes,c)}}if(this.isSkinnedMesh&&(s.bindMode=this.bindMode,s.bindMatrix=this.bindMatrix.toArray(),this.skeleton!==void 0&&(r(e.skeletons,this.skeleton),s.skeleton=this.skeleton.uuid)),this.material!==void 0)if(Array.isArray(this.material)){const a=[];for(let c=0,l=this.material.length;c<l;c++)a.push(r(e.materials,this.material[c]));s.material=a}else s.material=r(e.materials,this.material);if(this.children.length>0){s.children=[];for(let a=0;a<this.children.length;a++)s.children.push(this.children[a].toJSON(e).object)}if(this.animations.length>0){s.animations=[];for(let a=0;a<this.animations.length;a++){const c=this.animations[a];s.animations.push(r(e.animations,c))}}if(t){const a=o(e.geometries),c=o(e.materials),l=o(e.textures),u=o(e.images),f=o(e.shapes),d=o(e.skeletons),m=o(e.animations),g=o(e.nodes);a.length>0&&(i.geometries=a),c.length>0&&(i.materials=c),l.length>0&&(i.textures=l),u.length>0&&(i.images=u),f.length>0&&(i.shapes=f),d.length>0&&(i.skeletons=d),m.length>0&&(i.animations=m),g.length>0&&(i.nodes=g)}return i.object=s,i;function o(a){const c=[];for(const l in a){const u=a[l];delete u.metadata,c.push(u)}return c}}clone(e){return new this.constructor().copy(this,e)}copy(e,t=!0){if(this.name=e.name,this.up.copy(e.up),this.position.copy(e.position),this.rotation.order=e.rotation.order,this.quaternion.copy(e.quaternion),this.scale.copy(e.scale),this.matrix.copy(e.matrix),this.matrixWorld.copy(e.matrixWorld),this.matrixAutoUpdate=e.matrixAutoUpdate,this.matrixWorldAutoUpdate=e.matrixWorldAutoUpdate,this.matrixWorldNeedsUpdate=e.matrixWorldNeedsUpdate,this.layers.mask=e.layers.mask,this.visible=e.visible,this.castShadow=e.castShadow,this.receiveShadow=e.receiveShadow,this.frustumCulled=e.frustumCulled,this.renderOrder=e.renderOrder,this.animations=e.animations.slice(),this.userData=JSON.parse(JSON.stringify(e.userData)),t===!0)for(let i=0;i<e.children.length;i++){const s=e.children[i];this.add(s.clone())}return this}}kt.DEFAULT_UP=new z(0,1,0);kt.DEFAULT_MATRIX_AUTO_UPDATE=!0;kt.DEFAULT_MATRIX_WORLD_AUTO_UPDATE=!0;const nn=new z,Sn=new z,Yo=new z,Mn=new z,Ii=new z,Pi=new z,bl=new z,$o=new z,qo=new z,Ko=new z,jo=new ht,Zo=new ht,Jo=new ht;class on{constructor(e=new z,t=new z,i=new z){this.a=e,this.b=t,this.c=i}static getNormal(e,t,i,s){s.subVectors(i,t),nn.subVectors(e,t),s.cross(nn);const r=s.lengthSq();return r>0?s.multiplyScalar(1/Math.sqrt(r)):s.set(0,0,0)}static getBarycoord(e,t,i,s,r){nn.subVectors(s,t),Sn.subVectors(i,t),Yo.subVectors(e,t);const o=nn.dot(nn),a=nn.dot(Sn),c=nn.dot(Yo),l=Sn.dot(Sn),u=Sn.dot(Yo),f=o*l-a*a;if(f===0)return r.set(0,0,0),null;const d=1/f,m=(l*c-a*u)*d,g=(o*u-a*c)*d;return r.set(1-m-g,g,m)}static containsPoint(e,t,i,s){return this.getBarycoord(e,t,i,s,Mn)===null?!1:Mn.x>=0&&Mn.y>=0&&Mn.x+Mn.y<=1}static getInterpolation(e,t,i,s,r,o,a,c){return this.getBarycoord(e,t,i,s,Mn)===null?(c.x=0,c.y=0,"z"in c&&(c.z=0),"w"in c&&(c.w=0),null):(c.setScalar(0),c.addScaledVector(r,Mn.x),c.addScaledVector(o,Mn.y),c.addScaledVector(a,Mn.z),c)}static getInterpolatedAttribute(e,t,i,s,r,o){return jo.setScalar(0),Zo.setScalar(0),Jo.setScalar(0),jo.fromBufferAttribute(e,t),Zo.fromBufferAttribute(e,i),Jo.fromBufferAttribute(e,s),o.setScalar(0),o.addScaledVector(jo,r.x),o.addScaledVector(Zo,r.y),o.addScaledVector(Jo,r.z),o}static isFrontFacing(e,t,i,s){return nn.subVectors(i,t),Sn.subVectors(e,t),nn.cross(Sn).dot(s)<0}set(e,t,i){return this.a.copy(e),this.b.copy(t),this.c.copy(i),this}setFromPointsAndIndices(e,t,i,s){return this.a.copy(e[t]),this.b.copy(e[i]),this.c.copy(e[s]),this}setFromAttributeAndIndices(e,t,i,s){return this.a.fromBufferAttribute(e,t),this.b.fromBufferAttribute(e,i),this.c.fromBufferAttribute(e,s),this}clone(){return new this.constructor().copy(this)}copy(e){return this.a.copy(e.a),this.b.copy(e.b),this.c.copy(e.c),this}getArea(){return nn.subVectors(this.c,this.b),Sn.subVectors(this.a,this.b),nn.cross(Sn).length()*.5}getMidpoint(e){return e.addVectors(this.a,this.b).add(this.c).multiplyScalar(1/3)}getNormal(e){return on.getNormal(this.a,this.b,this.c,e)}getPlane(e){return e.setFromCoplanarPoints(this.a,this.b,this.c)}getBarycoord(e,t){return on.getBarycoord(e,this.a,this.b,this.c,t)}getInterpolation(e,t,i,s,r){return on.getInterpolation(e,this.a,this.b,this.c,t,i,s,r)}containsPoint(e){return on.containsPoint(e,this.a,this.b,this.c)}isFrontFacing(e){return on.isFrontFacing(this.a,this.b,this.c,e)}intersectsBox(e){return e.intersectsTriangle(this)}closestPointToPoint(e,t){const i=this.a,s=this.b,r=this.c;let o,a;Ii.subVectors(s,i),Pi.subVectors(r,i),$o.subVectors(e,i);const c=Ii.dot($o),l=Pi.dot($o);if(c<=0&&l<=0)return t.copy(i);qo.subVectors(e,s);const u=Ii.dot(qo),f=Pi.dot(qo);if(u>=0&&f<=u)return t.copy(s);const d=c*f-u*l;if(d<=0&&c>=0&&u<=0)return o=c/(c-u),t.copy(i).addScaledVector(Ii,o);Ko.subVectors(e,r);const m=Ii.dot(Ko),g=Pi.dot(Ko);if(g>=0&&m<=g)return t.copy(r);const _=m*l-c*g;if(_<=0&&l>=0&&g<=0)return a=l/(l-g),t.copy(i).addScaledVector(Pi,a);const h=u*g-m*f;if(h<=0&&f-u>=0&&m-g>=0)return bl.subVectors(r,s),a=(f-u)/(f-u+(m-g)),t.copy(s).addScaledVector(bl,a);const p=1/(h+_+d);return o=_*p,a=d*p,t.copy(i).addScaledVector(Ii,o).addScaledVector(Pi,a)}equals(e){return e.a.equals(this.a)&&e.b.equals(this.b)&&e.c.equals(this.c)}}const Vf={aliceblue:15792383,antiquewhite:16444375,aqua:65535,aquamarine:8388564,azure:15794175,beige:16119260,bisque:16770244,black:0,blanchedalmond:16772045,blue:255,blueviolet:9055202,brown:10824234,burlywood:14596231,cadetblue:6266528,chartreuse:8388352,chocolate:13789470,coral:16744272,cornflowerblue:6591981,cornsilk:16775388,crimson:14423100,cyan:65535,darkblue:139,darkcyan:35723,darkgoldenrod:12092939,darkgray:11119017,darkgreen:25600,darkgrey:11119017,darkkhaki:12433259,darkmagenta:9109643,darkolivegreen:5597999,darkorange:16747520,darkorchid:10040012,darkred:9109504,darksalmon:15308410,darkseagreen:9419919,darkslateblue:4734347,darkslategray:3100495,darkslategrey:3100495,darkturquoise:52945,darkviolet:9699539,deeppink:16716947,deepskyblue:49151,dimgray:6908265,dimgrey:6908265,dodgerblue:2003199,firebrick:11674146,floralwhite:16775920,forestgreen:2263842,fuchsia:16711935,gainsboro:14474460,ghostwhite:16316671,gold:16766720,goldenrod:14329120,gray:8421504,green:32768,greenyellow:11403055,grey:8421504,honeydew:15794160,hotpink:16738740,indianred:13458524,indigo:4915330,ivory:16777200,khaki:15787660,lavender:15132410,lavenderblush:16773365,lawngreen:8190976,lemonchiffon:16775885,lightblue:11393254,lightcoral:15761536,lightcyan:14745599,lightgoldenrodyellow:16448210,lightgray:13882323,lightgreen:9498256,lightgrey:13882323,lightpink:16758465,lightsalmon:16752762,lightseagreen:2142890,lightskyblue:8900346,lightslategray:7833753,lightslategrey:7833753,lightsteelblue:11584734,lightyellow:16777184,lime:65280,limegreen:3329330,linen:16445670,magenta:16711935,maroon:8388608,mediumaquamarine:6737322,mediumblue:205,mediumorchid:12211667,mediumpurple:9662683,mediumseagreen:3978097,mediumslateblue:8087790,mediumspringgreen:64154,mediumturquoise:4772300,mediumvioletred:13047173,midnightblue:1644912,mintcream:16121850,mistyrose:16770273,moccasin:16770229,navajowhite:16768685,navy:128,oldlace:16643558,olive:8421376,olivedrab:7048739,orange:16753920,orangered:16729344,orchid:14315734,palegoldenrod:15657130,palegreen:10025880,paleturquoise:11529966,palevioletred:14381203,papayawhip:16773077,peachpuff:16767673,peru:13468991,pink:16761035,plum:14524637,powderblue:11591910,purple:8388736,rebeccapurple:6697881,red:16711680,rosybrown:12357519,royalblue:4286945,saddlebrown:9127187,salmon:16416882,sandybrown:16032864,seagreen:3050327,seashell:16774638,sienna:10506797,silver:12632256,skyblue:8900331,slateblue:6970061,slategray:7372944,slategrey:7372944,snow:16775930,springgreen:65407,steelblue:4620980,tan:13808780,teal:32896,thistle:14204888,tomato:16737095,turquoise:4251856,violet:15631086,wheat:16113331,white:16777215,whitesmoke:16119285,yellow:16776960,yellowgreen:10145074},Bn={h:0,s:0,l:0},Qs={h:0,s:0,l:0};function Qo(n,e,t){return t<0&&(t+=1),t>1&&(t-=1),t<1/6?n+(e-n)*6*t:t<1/2?e:t<2/3?n+(e-n)*6*(2/3-t):n}class et{constructor(e,t,i){return this.isColor=!0,this.r=1,this.g=1,this.b=1,this.set(e,t,i)}set(e,t,i){if(t===void 0&&i===void 0){const s=e;s&&s.isColor?this.copy(s):typeof s=="number"?this.setHex(s):typeof s=="string"&&this.setStyle(s)}else this.setRGB(e,t,i);return this}setScalar(e){return this.r=e,this.g=e,this.b=e,this}setHex(e,t=un){return e=Math.floor(e),this.r=(e>>16&255)/255,this.g=(e>>8&255)/255,this.b=(e&255)/255,Qe.toWorkingColorSpace(this,t),this}setRGB(e,t,i,s=Qe.workingColorSpace){return this.r=e,this.g=t,this.b=i,Qe.toWorkingColorSpace(this,s),this}setHSL(e,t,i,s=Qe.workingColorSpace){if(e=Tp(e,1),t=Ot(t,0,1),i=Ot(i,0,1),t===0)this.r=this.g=this.b=i;else{const r=i<=.5?i*(1+t):i+t-i*t,o=2*i-r;this.r=Qo(o,r,e+1/3),this.g=Qo(o,r,e),this.b=Qo(o,r,e-1/3)}return Qe.toWorkingColorSpace(this,s),this}setStyle(e,t=un){function i(r){r!==void 0&&parseFloat(r)<1&&console.warn("THREE.Color: Alpha component of "+e+" will be ignored.")}let s;if(s=/^(\w+)\(([^\)]*)\)/.exec(e)){let r;const o=s[1],a=s[2];switch(o){case"rgb":case"rgba":if(r=/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return i(r[4]),this.setRGB(Math.min(255,parseInt(r[1],10))/255,Math.min(255,parseInt(r[2],10))/255,Math.min(255,parseInt(r[3],10))/255,t);if(r=/^\s*(\d+)\%\s*,\s*(\d+)\%\s*,\s*(\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return i(r[4]),this.setRGB(Math.min(100,parseInt(r[1],10))/100,Math.min(100,parseInt(r[2],10))/100,Math.min(100,parseInt(r[3],10))/100,t);break;case"hsl":case"hsla":if(r=/^\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\%\s*,\s*(\d*\.?\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return i(r[4]),this.setHSL(parseFloat(r[1])/360,parseFloat(r[2])/100,parseFloat(r[3])/100,t);break;default:console.warn("THREE.Color: Unknown color model "+e)}}else if(s=/^\#([A-Fa-f\d]+)$/.exec(e)){const r=s[1],o=r.length;if(o===3)return this.setRGB(parseInt(r.charAt(0),16)/15,parseInt(r.charAt(1),16)/15,parseInt(r.charAt(2),16)/15,t);if(o===6)return this.setHex(parseInt(r,16),t);console.warn("THREE.Color: Invalid hex color "+e)}else if(e&&e.length>0)return this.setColorName(e,t);return this}setColorName(e,t=un){const i=Vf[e.toLowerCase()];return i!==void 0?this.setHex(i,t):console.warn("THREE.Color: Unknown color "+e),this}clone(){return new this.constructor(this.r,this.g,this.b)}copy(e){return this.r=e.r,this.g=e.g,this.b=e.b,this}copySRGBToLinear(e){return this.r=Gi(e.r),this.g=Gi(e.g),this.b=Gi(e.b),this}copyLinearToSRGB(e){return this.r=Fo(e.r),this.g=Fo(e.g),this.b=Fo(e.b),this}convertSRGBToLinear(){return this.copySRGBToLinear(this),this}convertLinearToSRGB(){return this.copyLinearToSRGB(this),this}getHex(e=un){return Qe.fromWorkingColorSpace(wt.copy(this),e),Math.round(Ot(wt.r*255,0,255))*65536+Math.round(Ot(wt.g*255,0,255))*256+Math.round(Ot(wt.b*255,0,255))}getHexString(e=un){return("000000"+this.getHex(e).toString(16)).slice(-6)}getHSL(e,t=Qe.workingColorSpace){Qe.fromWorkingColorSpace(wt.copy(this),t);const i=wt.r,s=wt.g,r=wt.b,o=Math.max(i,s,r),a=Math.min(i,s,r);let c,l;const u=(a+o)/2;if(a===o)c=0,l=0;else{const f=o-a;switch(l=u<=.5?f/(o+a):f/(2-o-a),o){case i:c=(s-r)/f+(s<r?6:0);break;case s:c=(r-i)/f+2;break;case r:c=(i-s)/f+4;break}c/=6}return e.h=c,e.s=l,e.l=u,e}getRGB(e,t=Qe.workingColorSpace){return Qe.fromWorkingColorSpace(wt.copy(this),t),e.r=wt.r,e.g=wt.g,e.b=wt.b,e}getStyle(e=un){Qe.fromWorkingColorSpace(wt.copy(this),e);const t=wt.r,i=wt.g,s=wt.b;return e!==un?`color(${e} ${t.toFixed(3)} ${i.toFixed(3)} ${s.toFixed(3)})`:`rgb(${Math.round(t*255)},${Math.round(i*255)},${Math.round(s*255)})`}offsetHSL(e,t,i){return this.getHSL(Bn),this.setHSL(Bn.h+e,Bn.s+t,Bn.l+i)}add(e){return this.r+=e.r,this.g+=e.g,this.b+=e.b,this}addColors(e,t){return this.r=e.r+t.r,this.g=e.g+t.g,this.b=e.b+t.b,this}addScalar(e){return this.r+=e,this.g+=e,this.b+=e,this}sub(e){return this.r=Math.max(0,this.r-e.r),this.g=Math.max(0,this.g-e.g),this.b=Math.max(0,this.b-e.b),this}multiply(e){return this.r*=e.r,this.g*=e.g,this.b*=e.b,this}multiplyScalar(e){return this.r*=e,this.g*=e,this.b*=e,this}lerp(e,t){return this.r+=(e.r-this.r)*t,this.g+=(e.g-this.g)*t,this.b+=(e.b-this.b)*t,this}lerpColors(e,t,i){return this.r=e.r+(t.r-e.r)*i,this.g=e.g+(t.g-e.g)*i,this.b=e.b+(t.b-e.b)*i,this}lerpHSL(e,t){this.getHSL(Bn),e.getHSL(Qs);const i=No(Bn.h,Qs.h,t),s=No(Bn.s,Qs.s,t),r=No(Bn.l,Qs.l,t);return this.setHSL(i,s,r),this}setFromVector3(e){return this.r=e.x,this.g=e.y,this.b=e.z,this}applyMatrix3(e){const t=this.r,i=this.g,s=this.b,r=e.elements;return this.r=r[0]*t+r[3]*i+r[6]*s,this.g=r[1]*t+r[4]*i+r[7]*s,this.b=r[2]*t+r[5]*i+r[8]*s,this}equals(e){return e.r===this.r&&e.g===this.g&&e.b===this.b}fromArray(e,t=0){return this.r=e[t],this.g=e[t+1],this.b=e[t+2],this}toArray(e=[],t=0){return e[t]=this.r,e[t+1]=this.g,e[t+2]=this.b,e}fromBufferAttribute(e,t){return this.r=e.getX(t),this.g=e.getY(t),this.b=e.getZ(t),this}toJSON(){return this.getHex()}*[Symbol.iterator](){yield this.r,yield this.g,yield this.b}}const wt=new et;et.NAMES=Vf;let Vp=0;class Ns extends ts{constructor(){super(),this.isMaterial=!0,Object.defineProperty(this,"id",{value:Vp++}),this.uuid=Ds(),this.name="",this.type="Material",this.blending=Zt,this.side=Kn,this.vertexColors=!1,this.opacity=1,this.transparent=!1,this.alphaHash=!1,this.blendSrc=Ta,this.blendDst=Aa,this.blendEquation=fi,this.blendSrcAlpha=null,this.blendDstAlpha=null,this.blendEquationAlpha=null,this.blendColor=new et(0,0,0),this.blendAlpha=0,this.depthFunc=Xi,this.depthTest=!0,this.depthWrite=!0,this.stencilWriteMask=255,this.stencilFunc=ul,this.stencilRef=0,this.stencilFuncMask=255,this.stencilFail=Mi,this.stencilZFail=Mi,this.stencilZPass=Mi,this.stencilWrite=!1,this.clippingPlanes=null,this.clipIntersection=!1,this.clipShadows=!1,this.shadowSide=null,this.colorWrite=!0,this.precision=null,this.polygonOffset=!1,this.polygonOffsetFactor=0,this.polygonOffsetUnits=0,this.dithering=!1,this.alphaToCoverage=!1,this.premultipliedAlpha=!1,this.forceSinglePass=!1,this.visible=!0,this.toneMapped=!0,this.userData={},this.version=0,this._alphaTest=0}get alphaTest(){return this._alphaTest}set alphaTest(e){this._alphaTest>0!=e>0&&this.version++,this._alphaTest=e}onBeforeRender(){}onBeforeCompile(){}customProgramCacheKey(){return this.onBeforeCompile.toString()}setValues(e){if(e!==void 0)for(const t in e){const i=e[t];if(i===void 0){console.warn(`THREE.Material: parameter '${t}' has value of undefined.`);continue}const s=this[t];if(s===void 0){console.warn(`THREE.Material: '${t}' is not a property of THREE.${this.type}.`);continue}s&&s.isColor?s.set(i):s&&s.isVector3&&i&&i.isVector3?s.copy(i):this[t]=i}}toJSON(e){const t=e===void 0||typeof e=="string";t&&(e={textures:{},images:{}});const i={metadata:{version:4.6,type:"Material",generator:"Material.toJSON"}};i.uuid=this.uuid,i.type=this.type,this.name!==""&&(i.name=this.name),this.color&&this.color.isColor&&(i.color=this.color.getHex()),this.roughness!==void 0&&(i.roughness=this.roughness),this.metalness!==void 0&&(i.metalness=this.metalness),this.sheen!==void 0&&(i.sheen=this.sheen),this.sheenColor&&this.sheenColor.isColor&&(i.sheenColor=this.sheenColor.getHex()),this.sheenRoughness!==void 0&&(i.sheenRoughness=this.sheenRoughness),this.emissive&&this.emissive.isColor&&(i.emissive=this.emissive.getHex()),this.emissiveIntensity!==void 0&&this.emissiveIntensity!==1&&(i.emissiveIntensity=this.emissiveIntensity),this.specular&&this.specular.isColor&&(i.specular=this.specular.getHex()),this.specularIntensity!==void 0&&(i.specularIntensity=this.specularIntensity),this.specularColor&&this.specularColor.isColor&&(i.specularColor=this.specularColor.getHex()),this.shininess!==void 0&&(i.shininess=this.shininess),this.clearcoat!==void 0&&(i.clearcoat=this.clearcoat),this.clearcoatRoughness!==void 0&&(i.clearcoatRoughness=this.clearcoatRoughness),this.clearcoatMap&&this.clearcoatMap.isTexture&&(i.clearcoatMap=this.clearcoatMap.toJSON(e).uuid),this.clearcoatRoughnessMap&&this.clearcoatRoughnessMap.isTexture&&(i.clearcoatRoughnessMap=this.clearcoatRoughnessMap.toJSON(e).uuid),this.clearcoatNormalMap&&this.clearcoatNormalMap.isTexture&&(i.clearcoatNormalMap=this.clearcoatNormalMap.toJSON(e).uuid,i.clearcoatNormalScale=this.clearcoatNormalScale.toArray()),this.dispersion!==void 0&&(i.dispersion=this.dispersion),this.iridescence!==void 0&&(i.iridescence=this.iridescence),this.iridescenceIOR!==void 0&&(i.iridescenceIOR=this.iridescenceIOR),this.iridescenceThicknessRange!==void 0&&(i.iridescenceThicknessRange=this.iridescenceThicknessRange),this.iridescenceMap&&this.iridescenceMap.isTexture&&(i.iridescenceMap=this.iridescenceMap.toJSON(e).uuid),this.iridescenceThicknessMap&&this.iridescenceThicknessMap.isTexture&&(i.iridescenceThicknessMap=this.iridescenceThicknessMap.toJSON(e).uuid),this.anisotropy!==void 0&&(i.anisotropy=this.anisotropy),this.anisotropyRotation!==void 0&&(i.anisotropyRotation=this.anisotropyRotation),this.anisotropyMap&&this.anisotropyMap.isTexture&&(i.anisotropyMap=this.anisotropyMap.toJSON(e).uuid),this.map&&this.map.isTexture&&(i.map=this.map.toJSON(e).uuid),this.matcap&&this.matcap.isTexture&&(i.matcap=this.matcap.toJSON(e).uuid),this.alphaMap&&this.alphaMap.isTexture&&(i.alphaMap=this.alphaMap.toJSON(e).uuid),this.lightMap&&this.lightMap.isTexture&&(i.lightMap=this.lightMap.toJSON(e).uuid,i.lightMapIntensity=this.lightMapIntensity),this.aoMap&&this.aoMap.isTexture&&(i.aoMap=this.aoMap.toJSON(e).uuid,i.aoMapIntensity=this.aoMapIntensity),this.bumpMap&&this.bumpMap.isTexture&&(i.bumpMap=this.bumpMap.toJSON(e).uuid,i.bumpScale=this.bumpScale),this.normalMap&&this.normalMap.isTexture&&(i.normalMap=this.normalMap.toJSON(e).uuid,i.normalMapType=this.normalMapType,i.normalScale=this.normalScale.toArray()),this.displacementMap&&this.displacementMap.isTexture&&(i.displacementMap=this.displacementMap.toJSON(e).uuid,i.displacementScale=this.displacementScale,i.displacementBias=this.displacementBias),this.roughnessMap&&this.roughnessMap.isTexture&&(i.roughnessMap=this.roughnessMap.toJSON(e).uuid),this.metalnessMap&&this.metalnessMap.isTexture&&(i.metalnessMap=this.metalnessMap.toJSON(e).uuid),this.emissiveMap&&this.emissiveMap.isTexture&&(i.emissiveMap=this.emissiveMap.toJSON(e).uuid),this.specularMap&&this.specularMap.isTexture&&(i.specularMap=this.specularMap.toJSON(e).uuid),this.specularIntensityMap&&this.specularIntensityMap.isTexture&&(i.specularIntensityMap=this.specularIntensityMap.toJSON(e).uuid),this.specularColorMap&&this.specularColorMap.isTexture&&(i.specularColorMap=this.specularColorMap.toJSON(e).uuid),this.envMap&&this.envMap.isTexture&&(i.envMap=this.envMap.toJSON(e).uuid,this.combine!==void 0&&(i.combine=this.combine)),this.envMapRotation!==void 0&&(i.envMapRotation=this.envMapRotation.toArray()),this.envMapIntensity!==void 0&&(i.envMapIntensity=this.envMapIntensity),this.reflectivity!==void 0&&(i.reflectivity=this.reflectivity),this.refractionRatio!==void 0&&(i.refractionRatio=this.refractionRatio),this.gradientMap&&this.gradientMap.isTexture&&(i.gradientMap=this.gradientMap.toJSON(e).uuid),this.transmission!==void 0&&(i.transmission=this.transmission),this.transmissionMap&&this.transmissionMap.isTexture&&(i.transmissionMap=this.transmissionMap.toJSON(e).uuid),this.thickness!==void 0&&(i.thickness=this.thickness),this.thicknessMap&&this.thicknessMap.isTexture&&(i.thicknessMap=this.thicknessMap.toJSON(e).uuid),this.attenuationDistance!==void 0&&this.attenuationDistance!==1/0&&(i.attenuationDistance=this.attenuationDistance),this.attenuationColor!==void 0&&(i.attenuationColor=this.attenuationColor.getHex()),this.size!==void 0&&(i.size=this.size),this.shadowSide!==null&&(i.shadowSide=this.shadowSide),this.sizeAttenuation!==void 0&&(i.sizeAttenuation=this.sizeAttenuation),this.blending!==Zt&&(i.blending=this.blending),this.side!==Kn&&(i.side=this.side),this.vertexColors===!0&&(i.vertexColors=!0),this.opacity<1&&(i.opacity=this.opacity),this.transparent===!0&&(i.transparent=!0),this.blendSrc!==Ta&&(i.blendSrc=this.blendSrc),this.blendDst!==Aa&&(i.blendDst=this.blendDst),this.blendEquation!==fi&&(i.blendEquation=this.blendEquation),this.blendSrcAlpha!==null&&(i.blendSrcAlpha=this.blendSrcAlpha),this.blendDstAlpha!==null&&(i.blendDstAlpha=this.blendDstAlpha),this.blendEquationAlpha!==null&&(i.blendEquationAlpha=this.blendEquationAlpha),this.blendColor&&this.blendColor.isColor&&(i.blendColor=this.blendColor.getHex()),this.blendAlpha!==0&&(i.blendAlpha=this.blendAlpha),this.depthFunc!==Xi&&(i.depthFunc=this.depthFunc),this.depthTest===!1&&(i.depthTest=this.depthTest),this.depthWrite===!1&&(i.depthWrite=this.depthWrite),this.colorWrite===!1&&(i.colorWrite=this.colorWrite),this.stencilWriteMask!==255&&(i.stencilWriteMask=this.stencilWriteMask),this.stencilFunc!==ul&&(i.stencilFunc=this.stencilFunc),this.stencilRef!==0&&(i.stencilRef=this.stencilRef),this.stencilFuncMask!==255&&(i.stencilFuncMask=this.stencilFuncMask),this.stencilFail!==Mi&&(i.stencilFail=this.stencilFail),this.stencilZFail!==Mi&&(i.stencilZFail=this.stencilZFail),this.stencilZPass!==Mi&&(i.stencilZPass=this.stencilZPass),this.stencilWrite===!0&&(i.stencilWrite=this.stencilWrite),this.rotation!==void 0&&this.rotation!==0&&(i.rotation=this.rotation),this.polygonOffset===!0&&(i.polygonOffset=!0),this.polygonOffsetFactor!==0&&(i.polygonOffsetFactor=this.polygonOffsetFactor),this.polygonOffsetUnits!==0&&(i.polygonOffsetUnits=this.polygonOffsetUnits),this.linewidth!==void 0&&this.linewidth!==1&&(i.linewidth=this.linewidth),this.dashSize!==void 0&&(i.dashSize=this.dashSize),this.gapSize!==void 0&&(i.gapSize=this.gapSize),this.scale!==void 0&&(i.scale=this.scale),this.dithering===!0&&(i.dithering=!0),this.alphaTest>0&&(i.alphaTest=this.alphaTest),this.alphaHash===!0&&(i.alphaHash=!0),this.alphaToCoverage===!0&&(i.alphaToCoverage=!0),this.premultipliedAlpha===!0&&(i.premultipliedAlpha=!0),this.forceSinglePass===!0&&(i.forceSinglePass=!0),this.wireframe===!0&&(i.wireframe=!0),this.wireframeLinewidth>1&&(i.wireframeLinewidth=this.wireframeLinewidth),this.wireframeLinecap!=="round"&&(i.wireframeLinecap=this.wireframeLinecap),this.wireframeLinejoin!=="round"&&(i.wireframeLinejoin=this.wireframeLinejoin),this.flatShading===!0&&(i.flatShading=!0),this.visible===!1&&(i.visible=!1),this.toneMapped===!1&&(i.toneMapped=!1),this.fog===!1&&(i.fog=!1),Object.keys(this.userData).length>0&&(i.userData=this.userData);function s(r){const o=[];for(const a in r){const c=r[a];delete c.metadata,o.push(c)}return o}if(t){const r=s(e.textures),o=s(e.images);r.length>0&&(i.textures=r),o.length>0&&(i.images=o)}return i}clone(){return new this.constructor().copy(this)}copy(e){this.name=e.name,this.blending=e.blending,this.side=e.side,this.vertexColors=e.vertexColors,this.opacity=e.opacity,this.transparent=e.transparent,this.blendSrc=e.blendSrc,this.blendDst=e.blendDst,this.blendEquation=e.blendEquation,this.blendSrcAlpha=e.blendSrcAlpha,this.blendDstAlpha=e.blendDstAlpha,this.blendEquationAlpha=e.blendEquationAlpha,this.blendColor.copy(e.blendColor),this.blendAlpha=e.blendAlpha,this.depthFunc=e.depthFunc,this.depthTest=e.depthTest,this.depthWrite=e.depthWrite,this.stencilWriteMask=e.stencilWriteMask,this.stencilFunc=e.stencilFunc,this.stencilRef=e.stencilRef,this.stencilFuncMask=e.stencilFuncMask,this.stencilFail=e.stencilFail,this.stencilZFail=e.stencilZFail,this.stencilZPass=e.stencilZPass,this.stencilWrite=e.stencilWrite;const t=e.clippingPlanes;let i=null;if(t!==null){const s=t.length;i=new Array(s);for(let r=0;r!==s;++r)i[r]=t[r].clone()}return this.clippingPlanes=i,this.clipIntersection=e.clipIntersection,this.clipShadows=e.clipShadows,this.shadowSide=e.shadowSide,this.colorWrite=e.colorWrite,this.precision=e.precision,this.polygonOffset=e.polygonOffset,this.polygonOffsetFactor=e.polygonOffsetFactor,this.polygonOffsetUnits=e.polygonOffsetUnits,this.dithering=e.dithering,this.alphaTest=e.alphaTest,this.alphaHash=e.alphaHash,this.alphaToCoverage=e.alphaToCoverage,this.premultipliedAlpha=e.premultipliedAlpha,this.forceSinglePass=e.forceSinglePass,this.visible=e.visible,this.toneMapped=e.toneMapped,this.userData=JSON.parse(JSON.stringify(e.userData)),this}dispose(){this.dispatchEvent({type:"dispose"})}set needsUpdate(e){e===!0&&this.version++}onBuild(){console.warn("Material: onBuild() has been removed.")}}class Jt extends Ns{constructor(e){super(),this.isMeshBasicMaterial=!0,this.type="MeshBasicMaterial",this.color=new et(16777215),this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.specularMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new Dn,this.combine=Tf,this.reflectivity=1,this.refractionRatio=.98,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.fog=!0,this.setValues(e)}copy(e){return super.copy(e),this.color.copy(e.color),this.map=e.map,this.lightMap=e.lightMap,this.lightMapIntensity=e.lightMapIntensity,this.aoMap=e.aoMap,this.aoMapIntensity=e.aoMapIntensity,this.specularMap=e.specularMap,this.alphaMap=e.alphaMap,this.envMap=e.envMap,this.envMapRotation.copy(e.envMapRotation),this.combine=e.combine,this.reflectivity=e.reflectivity,this.refractionRatio=e.refractionRatio,this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this.wireframeLinecap=e.wireframeLinecap,this.wireframeLinejoin=e.wireframeLinejoin,this.fog=e.fog,this}}const gt=new z,er=new rt;class dn{constructor(e,t,i=!1){if(Array.isArray(e))throw new TypeError("THREE.BufferAttribute: array should be a Typed Array.");this.isBufferAttribute=!0,this.name="",this.array=e,this.itemSize=t,this.count=e!==void 0?e.length/t:0,this.normalized=i,this.usage=fl,this.updateRanges=[],this.gpuType=Cn,this.version=0}onUploadCallback(){}set needsUpdate(e){e===!0&&this.version++}setUsage(e){return this.usage=e,this}addUpdateRange(e,t){this.updateRanges.push({start:e,count:t})}clearUpdateRanges(){this.updateRanges.length=0}copy(e){return this.name=e.name,this.array=new e.array.constructor(e.array),this.itemSize=e.itemSize,this.count=e.count,this.normalized=e.normalized,this.usage=e.usage,this.gpuType=e.gpuType,this}copyAt(e,t,i){e*=this.itemSize,i*=t.itemSize;for(let s=0,r=this.itemSize;s<r;s++)this.array[e+s]=t.array[i+s];return this}copyArray(e){return this.array.set(e),this}applyMatrix3(e){if(this.itemSize===2)for(let t=0,i=this.count;t<i;t++)er.fromBufferAttribute(this,t),er.applyMatrix3(e),this.setXY(t,er.x,er.y);else if(this.itemSize===3)for(let t=0,i=this.count;t<i;t++)gt.fromBufferAttribute(this,t),gt.applyMatrix3(e),this.setXYZ(t,gt.x,gt.y,gt.z);return this}applyMatrix4(e){for(let t=0,i=this.count;t<i;t++)gt.fromBufferAttribute(this,t),gt.applyMatrix4(e),this.setXYZ(t,gt.x,gt.y,gt.z);return this}applyNormalMatrix(e){for(let t=0,i=this.count;t<i;t++)gt.fromBufferAttribute(this,t),gt.applyNormalMatrix(e),this.setXYZ(t,gt.x,gt.y,gt.z);return this}transformDirection(e){for(let t=0,i=this.count;t<i;t++)gt.fromBufferAttribute(this,t),gt.transformDirection(e),this.setXYZ(t,gt.x,gt.y,gt.z);return this}set(e,t=0){return this.array.set(e,t),this}getComponent(e,t){let i=this.array[e*this.itemSize+t];return this.normalized&&(i=os(i,this.array)),i}setComponent(e,t,i){return this.normalized&&(i=Nt(i,this.array)),this.array[e*this.itemSize+t]=i,this}getX(e){let t=this.array[e*this.itemSize];return this.normalized&&(t=os(t,this.array)),t}setX(e,t){return this.normalized&&(t=Nt(t,this.array)),this.array[e*this.itemSize]=t,this}getY(e){let t=this.array[e*this.itemSize+1];return this.normalized&&(t=os(t,this.array)),t}setY(e,t){return this.normalized&&(t=Nt(t,this.array)),this.array[e*this.itemSize+1]=t,this}getZ(e){let t=this.array[e*this.itemSize+2];return this.normalized&&(t=os(t,this.array)),t}setZ(e,t){return this.normalized&&(t=Nt(t,this.array)),this.array[e*this.itemSize+2]=t,this}getW(e){let t=this.array[e*this.itemSize+3];return this.normalized&&(t=os(t,this.array)),t}setW(e,t){return this.normalized&&(t=Nt(t,this.array)),this.array[e*this.itemSize+3]=t,this}setXY(e,t,i){return e*=this.itemSize,this.normalized&&(t=Nt(t,this.array),i=Nt(i,this.array)),this.array[e+0]=t,this.array[e+1]=i,this}setXYZ(e,t,i,s){return e*=this.itemSize,this.normalized&&(t=Nt(t,this.array),i=Nt(i,this.array),s=Nt(s,this.array)),this.array[e+0]=t,this.array[e+1]=i,this.array[e+2]=s,this}setXYZW(e,t,i,s,r){return e*=this.itemSize,this.normalized&&(t=Nt(t,this.array),i=Nt(i,this.array),s=Nt(s,this.array),r=Nt(r,this.array)),this.array[e+0]=t,this.array[e+1]=i,this.array[e+2]=s,this.array[e+3]=r,this}onUpload(e){return this.onUploadCallback=e,this}clone(){return new this.constructor(this.array,this.itemSize).copy(this)}toJSON(){const e={itemSize:this.itemSize,type:this.array.constructor.name,array:Array.from(this.array),normalized:this.normalized};return this.name!==""&&(e.name=this.name),this.usage!==fl&&(e.usage=this.usage),e}}class Wf extends dn{constructor(e,t,i){super(new Uint16Array(e),t,i)}}class Xf extends dn{constructor(e,t,i){super(new Uint32Array(e),t,i)}}class _t extends dn{constructor(e,t,i){super(new Float32Array(e),t,i)}}let Wp=0;const qt=new pt,ea=new kt,Di=new z,Xt=new Us,fs=new Us,Mt=new z;class Dt extends ts{constructor(){super(),this.isBufferGeometry=!0,Object.defineProperty(this,"id",{value:Wp++}),this.uuid=Ds(),this.name="",this.type="BufferGeometry",this.index=null,this.attributes={},this.morphAttributes={},this.morphTargetsRelative=!1,this.groups=[],this.boundingBox=null,this.boundingSphere=null,this.drawRange={start:0,count:1/0},this.userData={}}getIndex(){return this.index}setIndex(e){return Array.isArray(e)?this.index=new(Bf(e)?Xf:Wf)(e,1):this.index=e,this}getAttribute(e){return this.attributes[e]}setAttribute(e,t){return this.attributes[e]=t,this}deleteAttribute(e){return delete this.attributes[e],this}hasAttribute(e){return this.attributes[e]!==void 0}addGroup(e,t,i=0){this.groups.push({start:e,count:t,materialIndex:i})}clearGroups(){this.groups=[]}setDrawRange(e,t){this.drawRange.start=e,this.drawRange.count=t}applyMatrix4(e){const t=this.attributes.position;t!==void 0&&(t.applyMatrix4(e),t.needsUpdate=!0);const i=this.attributes.normal;if(i!==void 0){const r=new Ne().getNormalMatrix(e);i.applyNormalMatrix(r),i.needsUpdate=!0}const s=this.attributes.tangent;return s!==void 0&&(s.transformDirection(e),s.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this}applyQuaternion(e){return qt.makeRotationFromQuaternion(e),this.applyMatrix4(qt),this}rotateX(e){return qt.makeRotationX(e),this.applyMatrix4(qt),this}rotateY(e){return qt.makeRotationY(e),this.applyMatrix4(qt),this}rotateZ(e){return qt.makeRotationZ(e),this.applyMatrix4(qt),this}translate(e,t,i){return qt.makeTranslation(e,t,i),this.applyMatrix4(qt),this}scale(e,t,i){return qt.makeScale(e,t,i),this.applyMatrix4(qt),this}lookAt(e){return ea.lookAt(e),ea.updateMatrix(),this.applyMatrix4(ea.matrix),this}center(){return this.computeBoundingBox(),this.boundingBox.getCenter(Di).negate(),this.translate(Di.x,Di.y,Di.z),this}setFromPoints(e){const t=[];for(let i=0,s=e.length;i<s;i++){const r=e[i];t.push(r.x,r.y,r.z||0)}return this.setAttribute("position",new _t(t,3)),this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new Us);const e=this.attributes.position,t=this.morphAttributes.position;if(e&&e.isGLBufferAttribute){console.error("THREE.BufferGeometry.computeBoundingBox(): GLBufferAttribute requires a manual bounding box.",this),this.boundingBox.set(new z(-1/0,-1/0,-1/0),new z(1/0,1/0,1/0));return}if(e!==void 0){if(this.boundingBox.setFromBufferAttribute(e),t)for(let i=0,s=t.length;i<s;i++){const r=t[i];Xt.setFromBufferAttribute(r),this.morphTargetsRelative?(Mt.addVectors(this.boundingBox.min,Xt.min),this.boundingBox.expandByPoint(Mt),Mt.addVectors(this.boundingBox.max,Xt.max),this.boundingBox.expandByPoint(Mt)):(this.boundingBox.expandByPoint(Xt.min),this.boundingBox.expandByPoint(Xt.max))}}else this.boundingBox.makeEmpty();(isNaN(this.boundingBox.min.x)||isNaN(this.boundingBox.min.y)||isNaN(this.boundingBox.min.z))&&console.error('THREE.BufferGeometry.computeBoundingBox(): Computed min/max have NaN values. The "position" attribute is likely to have NaN values.',this)}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new uo);const e=this.attributes.position,t=this.morphAttributes.position;if(e&&e.isGLBufferAttribute){console.error("THREE.BufferGeometry.computeBoundingSphere(): GLBufferAttribute requires a manual bounding sphere.",this),this.boundingSphere.set(new z,1/0);return}if(e){const i=this.boundingSphere.center;if(Xt.setFromBufferAttribute(e),t)for(let r=0,o=t.length;r<o;r++){const a=t[r];fs.setFromBufferAttribute(a),this.morphTargetsRelative?(Mt.addVectors(Xt.min,fs.min),Xt.expandByPoint(Mt),Mt.addVectors(Xt.max,fs.max),Xt.expandByPoint(Mt)):(Xt.expandByPoint(fs.min),Xt.expandByPoint(fs.max))}Xt.getCenter(i);let s=0;for(let r=0,o=e.count;r<o;r++)Mt.fromBufferAttribute(e,r),s=Math.max(s,i.distanceToSquared(Mt));if(t)for(let r=0,o=t.length;r<o;r++){const a=t[r],c=this.morphTargetsRelative;for(let l=0,u=a.count;l<u;l++)Mt.fromBufferAttribute(a,l),c&&(Di.fromBufferAttribute(e,l),Mt.add(Di)),s=Math.max(s,i.distanceToSquared(Mt))}this.boundingSphere.radius=Math.sqrt(s),isNaN(this.boundingSphere.radius)&&console.error('THREE.BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.',this)}}computeTangents(){const e=this.index,t=this.attributes;if(e===null||t.position===void 0||t.normal===void 0||t.uv===void 0){console.error("THREE.BufferGeometry: .computeTangents() failed. Missing required attributes (index, position, normal or uv)");return}const i=t.position,s=t.normal,r=t.uv;this.hasAttribute("tangent")===!1&&this.setAttribute("tangent",new dn(new Float32Array(4*i.count),4));const o=this.getAttribute("tangent"),a=[],c=[];for(let R=0;R<i.count;R++)a[R]=new z,c[R]=new z;const l=new z,u=new z,f=new z,d=new rt,m=new rt,g=new rt,_=new z,h=new z;function p(R,$,v){l.fromBufferAttribute(i,R),u.fromBufferAttribute(i,$),f.fromBufferAttribute(i,v),d.fromBufferAttribute(r,R),m.fromBufferAttribute(r,$),g.fromBufferAttribute(r,v),u.sub(l),f.sub(l),m.sub(d),g.sub(d);const M=1/(m.x*g.y-g.x*m.y);isFinite(M)&&(_.copy(u).multiplyScalar(g.y).addScaledVector(f,-m.y).multiplyScalar(M),h.copy(f).multiplyScalar(m.x).addScaledVector(u,-g.x).multiplyScalar(M),a[R].add(_),a[$].add(_),a[v].add(_),c[R].add(h),c[$].add(h),c[v].add(h))}let y=this.groups;y.length===0&&(y=[{start:0,count:e.count}]);for(let R=0,$=y.length;R<$;++R){const v=y[R],M=v.start,G=v.count;for(let P=M,O=M+G;P<O;P+=3)p(e.getX(P+0),e.getX(P+1),e.getX(P+2))}const x=new z,b=new z,C=new z,w=new z;function T(R){C.fromBufferAttribute(s,R),w.copy(C);const $=a[R];x.copy($),x.sub(C.multiplyScalar(C.dot($))).normalize(),b.crossVectors(w,$);const M=b.dot(c[R])<0?-1:1;o.setXYZW(R,x.x,x.y,x.z,M)}for(let R=0,$=y.length;R<$;++R){const v=y[R],M=v.start,G=v.count;for(let P=M,O=M+G;P<O;P+=3)T(e.getX(P+0)),T(e.getX(P+1)),T(e.getX(P+2))}}computeVertexNormals(){const e=this.index,t=this.getAttribute("position");if(t!==void 0){let i=this.getAttribute("normal");if(i===void 0)i=new dn(new Float32Array(t.count*3),3),this.setAttribute("normal",i);else for(let d=0,m=i.count;d<m;d++)i.setXYZ(d,0,0,0);const s=new z,r=new z,o=new z,a=new z,c=new z,l=new z,u=new z,f=new z;if(e)for(let d=0,m=e.count;d<m;d+=3){const g=e.getX(d+0),_=e.getX(d+1),h=e.getX(d+2);s.fromBufferAttribute(t,g),r.fromBufferAttribute(t,_),o.fromBufferAttribute(t,h),u.subVectors(o,r),f.subVectors(s,r),u.cross(f),a.fromBufferAttribute(i,g),c.fromBufferAttribute(i,_),l.fromBufferAttribute(i,h),a.add(u),c.add(u),l.add(u),i.setXYZ(g,a.x,a.y,a.z),i.setXYZ(_,c.x,c.y,c.z),i.setXYZ(h,l.x,l.y,l.z)}else for(let d=0,m=t.count;d<m;d+=3)s.fromBufferAttribute(t,d+0),r.fromBufferAttribute(t,d+1),o.fromBufferAttribute(t,d+2),u.subVectors(o,r),f.subVectors(s,r),u.cross(f),i.setXYZ(d+0,u.x,u.y,u.z),i.setXYZ(d+1,u.x,u.y,u.z),i.setXYZ(d+2,u.x,u.y,u.z);this.normalizeNormals(),i.needsUpdate=!0}}normalizeNormals(){const e=this.attributes.normal;for(let t=0,i=e.count;t<i;t++)Mt.fromBufferAttribute(e,t),Mt.normalize(),e.setXYZ(t,Mt.x,Mt.y,Mt.z)}toNonIndexed(){function e(a,c){const l=a.array,u=a.itemSize,f=a.normalized,d=new l.constructor(c.length*u);let m=0,g=0;for(let _=0,h=c.length;_<h;_++){a.isInterleavedBufferAttribute?m=c[_]*a.data.stride+a.offset:m=c[_]*u;for(let p=0;p<u;p++)d[g++]=l[m++]}return new dn(d,u,f)}if(this.index===null)return console.warn("THREE.BufferGeometry.toNonIndexed(): BufferGeometry is already non-indexed."),this;const t=new Dt,i=this.index.array,s=this.attributes;for(const a in s){const c=s[a],l=e(c,i);t.setAttribute(a,l)}const r=this.morphAttributes;for(const a in r){const c=[],l=r[a];for(let u=0,f=l.length;u<f;u++){const d=l[u],m=e(d,i);c.push(m)}t.morphAttributes[a]=c}t.morphTargetsRelative=this.morphTargetsRelative;const o=this.groups;for(let a=0,c=o.length;a<c;a++){const l=o[a];t.addGroup(l.start,l.count,l.materialIndex)}return t}toJSON(){const e={metadata:{version:4.6,type:"BufferGeometry",generator:"BufferGeometry.toJSON"}};if(e.uuid=this.uuid,e.type=this.type,this.name!==""&&(e.name=this.name),Object.keys(this.userData).length>0&&(e.userData=this.userData),this.parameters!==void 0){const c=this.parameters;for(const l in c)c[l]!==void 0&&(e[l]=c[l]);return e}e.data={attributes:{}};const t=this.index;t!==null&&(e.data.index={type:t.array.constructor.name,array:Array.prototype.slice.call(t.array)});const i=this.attributes;for(const c in i){const l=i[c];e.data.attributes[c]=l.toJSON(e.data)}const s={};let r=!1;for(const c in this.morphAttributes){const l=this.morphAttributes[c],u=[];for(let f=0,d=l.length;f<d;f++){const m=l[f];u.push(m.toJSON(e.data))}u.length>0&&(s[c]=u,r=!0)}r&&(e.data.morphAttributes=s,e.data.morphTargetsRelative=this.morphTargetsRelative);const o=this.groups;o.length>0&&(e.data.groups=JSON.parse(JSON.stringify(o)));const a=this.boundingSphere;return a!==null&&(e.data.boundingSphere={center:a.center.toArray(),radius:a.radius}),e}clone(){return new this.constructor().copy(this)}copy(e){this.index=null,this.attributes={},this.morphAttributes={},this.groups=[],this.boundingBox=null,this.boundingSphere=null;const t={};this.name=e.name;const i=e.index;i!==null&&this.setIndex(i.clone(t));const s=e.attributes;for(const l in s){const u=s[l];this.setAttribute(l,u.clone(t))}const r=e.morphAttributes;for(const l in r){const u=[],f=r[l];for(let d=0,m=f.length;d<m;d++)u.push(f[d].clone(t));this.morphAttributes[l]=u}this.morphTargetsRelative=e.morphTargetsRelative;const o=e.groups;for(let l=0,u=o.length;l<u;l++){const f=o[l];this.addGroup(f.start,f.count,f.materialIndex)}const a=e.boundingBox;a!==null&&(this.boundingBox=a.clone());const c=e.boundingSphere;return c!==null&&(this.boundingSphere=c.clone()),this.drawRange.start=e.drawRange.start,this.drawRange.count=e.drawRange.count,this.userData=e.userData,this}dispose(){this.dispatchEvent({type:"dispose"})}}const Tl=new pt,ri=new zf,tr=new uo,Al=new z,nr=new z,ir=new z,sr=new z,ta=new z,rr=new z,wl=new z,or=new z;class xt extends kt{constructor(e=new Dt,t=new Jt){super(),this.isMesh=!0,this.type="Mesh",this.geometry=e,this.material=t,this.updateMorphTargets()}copy(e,t){return super.copy(e,t),e.morphTargetInfluences!==void 0&&(this.morphTargetInfluences=e.morphTargetInfluences.slice()),e.morphTargetDictionary!==void 0&&(this.morphTargetDictionary=Object.assign({},e.morphTargetDictionary)),this.material=Array.isArray(e.material)?e.material.slice():e.material,this.geometry=e.geometry,this}updateMorphTargets(){const t=this.geometry.morphAttributes,i=Object.keys(t);if(i.length>0){const s=t[i[0]];if(s!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let r=0,o=s.length;r<o;r++){const a=s[r].name||String(r);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=r}}}}getVertexPosition(e,t){const i=this.geometry,s=i.attributes.position,r=i.morphAttributes.position,o=i.morphTargetsRelative;t.fromBufferAttribute(s,e);const a=this.morphTargetInfluences;if(r&&a){rr.set(0,0,0);for(let c=0,l=r.length;c<l;c++){const u=a[c],f=r[c];u!==0&&(ta.fromBufferAttribute(f,e),o?rr.addScaledVector(ta,u):rr.addScaledVector(ta.sub(t),u))}t.add(rr)}return t}raycast(e,t){const i=this.geometry,s=this.material,r=this.matrixWorld;s!==void 0&&(i.boundingSphere===null&&i.computeBoundingSphere(),tr.copy(i.boundingSphere),tr.applyMatrix4(r),ri.copy(e.ray).recast(e.near),!(tr.containsPoint(ri.origin)===!1&&(ri.intersectSphere(tr,Al)===null||ri.origin.distanceToSquared(Al)>(e.far-e.near)**2))&&(Tl.copy(r).invert(),ri.copy(e.ray).applyMatrix4(Tl),!(i.boundingBox!==null&&ri.intersectsBox(i.boundingBox)===!1)&&this._computeIntersections(e,t,ri)))}_computeIntersections(e,t,i){let s;const r=this.geometry,o=this.material,a=r.index,c=r.attributes.position,l=r.attributes.uv,u=r.attributes.uv1,f=r.attributes.normal,d=r.groups,m=r.drawRange;if(a!==null)if(Array.isArray(o))for(let g=0,_=d.length;g<_;g++){const h=d[g],p=o[h.materialIndex],y=Math.max(h.start,m.start),x=Math.min(a.count,Math.min(h.start+h.count,m.start+m.count));for(let b=y,C=x;b<C;b+=3){const w=a.getX(b),T=a.getX(b+1),R=a.getX(b+2);s=ar(this,p,e,i,l,u,f,w,T,R),s&&(s.faceIndex=Math.floor(b/3),s.face.materialIndex=h.materialIndex,t.push(s))}}else{const g=Math.max(0,m.start),_=Math.min(a.count,m.start+m.count);for(let h=g,p=_;h<p;h+=3){const y=a.getX(h),x=a.getX(h+1),b=a.getX(h+2);s=ar(this,o,e,i,l,u,f,y,x,b),s&&(s.faceIndex=Math.floor(h/3),t.push(s))}}else if(c!==void 0)if(Array.isArray(o))for(let g=0,_=d.length;g<_;g++){const h=d[g],p=o[h.materialIndex],y=Math.max(h.start,m.start),x=Math.min(c.count,Math.min(h.start+h.count,m.start+m.count));for(let b=y,C=x;b<C;b+=3){const w=b,T=b+1,R=b+2;s=ar(this,p,e,i,l,u,f,w,T,R),s&&(s.faceIndex=Math.floor(b/3),s.face.materialIndex=h.materialIndex,t.push(s))}}else{const g=Math.max(0,m.start),_=Math.min(c.count,m.start+m.count);for(let h=g,p=_;h<p;h+=3){const y=h,x=h+1,b=h+2;s=ar(this,o,e,i,l,u,f,y,x,b),s&&(s.faceIndex=Math.floor(h/3),t.push(s))}}}}function Xp(n,e,t,i,s,r,o,a){let c;if(e.side===Bt?c=i.intersectTriangle(o,r,s,!0,a):c=i.intersectTriangle(s,r,o,e.side===Kn,a),c===null)return null;or.copy(a),or.applyMatrix4(n.matrixWorld);const l=t.ray.origin.distanceTo(or);return l<t.near||l>t.far?null:{distance:l,point:or.clone(),object:n}}function ar(n,e,t,i,s,r,o,a,c,l){n.getVertexPosition(a,nr),n.getVertexPosition(c,ir),n.getVertexPosition(l,sr);const u=Xp(n,e,t,i,nr,ir,sr,wl);if(u){const f=new z;on.getBarycoord(wl,nr,ir,sr,f),s&&(u.uv=on.getInterpolatedAttribute(s,a,c,l,f,new rt)),r&&(u.uv1=on.getInterpolatedAttribute(r,a,c,l,f,new rt)),o&&(u.normal=on.getInterpolatedAttribute(o,a,c,l,f,new z),u.normal.dot(i.direction)>0&&u.normal.multiplyScalar(-1));const d={a,b:c,c:l,normal:new z,materialIndex:0};on.getNormal(nr,ir,sr,d.normal),u.face=d,u.barycoord=f}return u}class Os extends Dt{constructor(e=1,t=1,i=1,s=1,r=1,o=1){super(),this.type="BoxGeometry",this.parameters={width:e,height:t,depth:i,widthSegments:s,heightSegments:r,depthSegments:o};const a=this;s=Math.floor(s),r=Math.floor(r),o=Math.floor(o);const c=[],l=[],u=[],f=[];let d=0,m=0;g("z","y","x",-1,-1,i,t,e,o,r,0),g("z","y","x",1,-1,i,t,-e,o,r,1),g("x","z","y",1,1,e,i,t,s,o,2),g("x","z","y",1,-1,e,i,-t,s,o,3),g("x","y","z",1,-1,e,t,i,s,r,4),g("x","y","z",-1,-1,e,t,-i,s,r,5),this.setIndex(c),this.setAttribute("position",new _t(l,3)),this.setAttribute("normal",new _t(u,3)),this.setAttribute("uv",new _t(f,2));function g(_,h,p,y,x,b,C,w,T,R,$){const v=b/T,M=C/R,G=b/2,P=C/2,O=w/2,B=T+1,F=R+1;let W=0,N=0;const J=new z;for(let se=0;se<F;se++){const ne=se*M-P;for(let ye=0;ye<B;ye++){const Le=ye*v-G;J[_]=Le*y,J[h]=ne*x,J[p]=O,l.push(J.x,J.y,J.z),J[_]=0,J[h]=0,J[p]=w>0?1:-1,u.push(J.x,J.y,J.z),f.push(ye/T),f.push(1-se/R),W+=1}}for(let se=0;se<R;se++)for(let ne=0;ne<T;ne++){const ye=d+ne+B*se,Le=d+ne+B*(se+1),Y=d+(ne+1)+B*(se+1),Q=d+(ne+1)+B*se;c.push(ye,Le,Q),c.push(Le,Y,Q),N+=6}a.addGroup(m,N,$),m+=N,d+=W}}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new Os(e.width,e.height,e.depth,e.widthSegments,e.heightSegments,e.depthSegments)}}function ji(n){const e={};for(const t in n){e[t]={};for(const i in n[t]){const s=n[t][i];s&&(s.isColor||s.isMatrix3||s.isMatrix4||s.isVector2||s.isVector3||s.isVector4||s.isTexture||s.isQuaternion)?s.isRenderTargetTexture?(console.warn("UniformsUtils: Textures of render targets cannot be cloned via cloneUniforms() or mergeUniforms()."),e[t][i]=null):e[t][i]=s.clone():Array.isArray(s)?e[t][i]=s.slice():e[t][i]=s}}return e}function Rt(n){const e={};for(let t=0;t<n.length;t++){const i=ji(n[t]);for(const s in i)e[s]=i[s]}return e}function Yp(n){const e=[];for(let t=0;t<n.length;t++)e.push(n[t].clone());return e}function Yf(n){const e=n.getRenderTarget();return e===null?n.outputColorSpace:e.isXRRenderTarget===!0?e.texture.colorSpace:Qe.workingColorSpace}const $p={clone:ji,merge:Rt};var qp=`void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,Kp=`void main() {
	gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 );
}`;class jn extends Ns{constructor(e){super(),this.isShaderMaterial=!0,this.type="ShaderMaterial",this.defines={},this.uniforms={},this.uniformsGroups=[],this.vertexShader=qp,this.fragmentShader=Kp,this.linewidth=1,this.wireframe=!1,this.wireframeLinewidth=1,this.fog=!1,this.lights=!1,this.clipping=!1,this.forceSinglePass=!0,this.extensions={clipCullDistance:!1,multiDraw:!1},this.defaultAttributeValues={color:[1,1,1],uv:[0,0],uv1:[0,0]},this.index0AttributeName=void 0,this.uniformsNeedUpdate=!1,this.glslVersion=null,e!==void 0&&this.setValues(e)}copy(e){return super.copy(e),this.fragmentShader=e.fragmentShader,this.vertexShader=e.vertexShader,this.uniforms=ji(e.uniforms),this.uniformsGroups=Yp(e.uniformsGroups),this.defines=Object.assign({},e.defines),this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this.fog=e.fog,this.lights=e.lights,this.clipping=e.clipping,this.extensions=Object.assign({},e.extensions),this.glslVersion=e.glslVersion,this}toJSON(e){const t=super.toJSON(e);t.glslVersion=this.glslVersion,t.uniforms={};for(const s in this.uniforms){const o=this.uniforms[s].value;o&&o.isTexture?t.uniforms[s]={type:"t",value:o.toJSON(e).uuid}:o&&o.isColor?t.uniforms[s]={type:"c",value:o.getHex()}:o&&o.isVector2?t.uniforms[s]={type:"v2",value:o.toArray()}:o&&o.isVector3?t.uniforms[s]={type:"v3",value:o.toArray()}:o&&o.isVector4?t.uniforms[s]={type:"v4",value:o.toArray()}:o&&o.isMatrix3?t.uniforms[s]={type:"m3",value:o.toArray()}:o&&o.isMatrix4?t.uniforms[s]={type:"m4",value:o.toArray()}:t.uniforms[s]={value:o}}Object.keys(this.defines).length>0&&(t.defines=this.defines),t.vertexShader=this.vertexShader,t.fragmentShader=this.fragmentShader,t.lights=this.lights,t.clipping=this.clipping;const i={};for(const s in this.extensions)this.extensions[s]===!0&&(i[s]=!0);return Object.keys(i).length>0&&(t.extensions=i),t}}class $f extends kt{constructor(){super(),this.isCamera=!0,this.type="Camera",this.matrixWorldInverse=new pt,this.projectionMatrix=new pt,this.projectionMatrixInverse=new pt,this.coordinateSystem=Rn}copy(e,t){return super.copy(e,t),this.matrixWorldInverse.copy(e.matrixWorldInverse),this.projectionMatrix.copy(e.projectionMatrix),this.projectionMatrixInverse.copy(e.projectionMatrixInverse),this.coordinateSystem=e.coordinateSystem,this}getWorldDirection(e){return super.getWorldDirection(e).negate()}updateMatrixWorld(e){super.updateMatrixWorld(e),this.matrixWorldInverse.copy(this.matrixWorld).invert()}updateWorldMatrix(e,t){super.updateWorldMatrix(e,t),this.matrixWorldInverse.copy(this.matrixWorld).invert()}clone(){return new this.constructor().copy(this)}}const kn=new z,Cl=new rt,Rl=new rt;class rn extends $f{constructor(e=50,t=1,i=.1,s=2e3){super(),this.isPerspectiveCamera=!0,this.type="PerspectiveCamera",this.fov=e,this.zoom=1,this.near=i,this.far=s,this.focus=10,this.aspect=t,this.view=null,this.filmGauge=35,this.filmOffset=0,this.updateProjectionMatrix()}copy(e,t){return super.copy(e,t),this.fov=e.fov,this.zoom=e.zoom,this.near=e.near,this.far=e.far,this.focus=e.focus,this.aspect=e.aspect,this.view=e.view===null?null:Object.assign({},e.view),this.filmGauge=e.filmGauge,this.filmOffset=e.filmOffset,this}setFocalLength(e){const t=.5*this.getFilmHeight()/e;this.fov=uc*2*Math.atan(t),this.updateProjectionMatrix()}getFocalLength(){const e=Math.tan(Uo*.5*this.fov);return .5*this.getFilmHeight()/e}getEffectiveFOV(){return uc*2*Math.atan(Math.tan(Uo*.5*this.fov)/this.zoom)}getFilmWidth(){return this.filmGauge*Math.min(this.aspect,1)}getFilmHeight(){return this.filmGauge/Math.max(this.aspect,1)}getViewBounds(e,t,i){kn.set(-1,-1,.5).applyMatrix4(this.projectionMatrixInverse),t.set(kn.x,kn.y).multiplyScalar(-e/kn.z),kn.set(1,1,.5).applyMatrix4(this.projectionMatrixInverse),i.set(kn.x,kn.y).multiplyScalar(-e/kn.z)}getViewSize(e,t){return this.getViewBounds(e,Cl,Rl),t.subVectors(Rl,Cl)}setViewOffset(e,t,i,s,r,o){this.aspect=e/t,this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=e,this.view.fullHeight=t,this.view.offsetX=i,this.view.offsetY=s,this.view.width=r,this.view.height=o,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){const e=this.near;let t=e*Math.tan(Uo*.5*this.fov)/this.zoom,i=2*t,s=this.aspect*i,r=-.5*s;const o=this.view;if(this.view!==null&&this.view.enabled){const c=o.fullWidth,l=o.fullHeight;r+=o.offsetX*s/c,t-=o.offsetY*i/l,s*=o.width/c,i*=o.height/l}const a=this.filmOffset;a!==0&&(r+=e*a/this.getFilmWidth()),this.projectionMatrix.makePerspective(r,r+s,t,t-i,e,this.far,this.coordinateSystem),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(e){const t=super.toJSON(e);return t.object.fov=this.fov,t.object.zoom=this.zoom,t.object.near=this.near,t.object.far=this.far,t.object.focus=this.focus,t.object.aspect=this.aspect,this.view!==null&&(t.object.view=Object.assign({},this.view)),t.object.filmGauge=this.filmGauge,t.object.filmOffset=this.filmOffset,t}}const Li=-90,Ui=1;class jp extends kt{constructor(e,t,i){super(),this.type="CubeCamera",this.renderTarget=i,this.coordinateSystem=null,this.activeMipmapLevel=0;const s=new rn(Li,Ui,e,t);s.layers=this.layers,this.add(s);const r=new rn(Li,Ui,e,t);r.layers=this.layers,this.add(r);const o=new rn(Li,Ui,e,t);o.layers=this.layers,this.add(o);const a=new rn(Li,Ui,e,t);a.layers=this.layers,this.add(a);const c=new rn(Li,Ui,e,t);c.layers=this.layers,this.add(c);const l=new rn(Li,Ui,e,t);l.layers=this.layers,this.add(l)}updateCoordinateSystem(){const e=this.coordinateSystem,t=this.children.concat(),[i,s,r,o,a,c]=t;for(const l of t)this.remove(l);if(e===Rn)i.up.set(0,1,0),i.lookAt(1,0,0),s.up.set(0,1,0),s.lookAt(-1,0,0),r.up.set(0,0,-1),r.lookAt(0,1,0),o.up.set(0,0,1),o.lookAt(0,-1,0),a.up.set(0,1,0),a.lookAt(0,0,1),c.up.set(0,1,0),c.lookAt(0,0,-1);else if(e===Gr)i.up.set(0,-1,0),i.lookAt(-1,0,0),s.up.set(0,-1,0),s.lookAt(1,0,0),r.up.set(0,0,1),r.lookAt(0,1,0),o.up.set(0,0,-1),o.lookAt(0,-1,0),a.up.set(0,-1,0),a.lookAt(0,0,1),c.up.set(0,-1,0),c.lookAt(0,0,-1);else throw new Error("THREE.CubeCamera.updateCoordinateSystem(): Invalid coordinate system: "+e);for(const l of t)this.add(l),l.updateMatrixWorld()}update(e,t){this.parent===null&&this.updateMatrixWorld();const{renderTarget:i,activeMipmapLevel:s}=this;this.coordinateSystem!==e.coordinateSystem&&(this.coordinateSystem=e.coordinateSystem,this.updateCoordinateSystem());const[r,o,a,c,l,u]=this.children,f=e.getRenderTarget(),d=e.getActiveCubeFace(),m=e.getActiveMipmapLevel(),g=e.xr.enabled;e.xr.enabled=!1;const _=i.texture.generateMipmaps;i.texture.generateMipmaps=!1,e.setRenderTarget(i,0,s),e.render(t,r),e.setRenderTarget(i,1,s),e.render(t,o),e.setRenderTarget(i,2,s),e.render(t,a),e.setRenderTarget(i,3,s),e.render(t,c),e.setRenderTarget(i,4,s),e.render(t,l),i.texture.generateMipmaps=_,e.setRenderTarget(i,5,s),e.render(t,u),e.setRenderTarget(f,d,m),e.xr.enabled=g,i.texture.needsPMREMUpdate=!0}}class qf extends Pt{constructor(e,t,i,s,r,o,a,c,l,u){e=e!==void 0?e:[],t=t!==void 0?t:Yi,super(e,t,i,s,r,o,a,c,l,u),this.isCubeTexture=!0,this.flipY=!1}get images(){return this.image}set images(e){this.image=e}}class Zp extends _i{constructor(e=1,t={}){super(e,e,t),this.isWebGLCubeRenderTarget=!0;const i={width:e,height:e,depth:1},s=[i,i,i,i,i,i];this.texture=new qf(s,t.mapping,t.wrapS,t.wrapT,t.magFilter,t.minFilter,t.format,t.type,t.anisotropy,t.colorSpace),this.texture.isRenderTargetTexture=!0,this.texture.generateMipmaps=t.generateMipmaps!==void 0?t.generateMipmaps:!1,this.texture.minFilter=t.minFilter!==void 0?t.minFilter:Yt}fromEquirectangularTexture(e,t){this.texture.type=t.type,this.texture.colorSpace=t.colorSpace,this.texture.generateMipmaps=t.generateMipmaps,this.texture.minFilter=t.minFilter,this.texture.magFilter=t.magFilter;const i={uniforms:{tEquirect:{value:null}},vertexShader:`

				varying vec3 vWorldDirection;

				vec3 transformDirection( in vec3 dir, in mat4 matrix ) {

					return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );

				}

				void main() {

					vWorldDirection = transformDirection( position, modelMatrix );

					#include <begin_vertex>
					#include <project_vertex>

				}
			`,fragmentShader:`

				uniform sampler2D tEquirect;

				varying vec3 vWorldDirection;

				#include <common>

				void main() {

					vec3 direction = normalize( vWorldDirection );

					vec2 sampleUV = equirectUv( direction );

					gl_FragColor = texture2D( tEquirect, sampleUV );

				}
			`},s=new Os(5,5,5),r=new jn({name:"CubemapFromEquirect",uniforms:ji(i.uniforms),vertexShader:i.vertexShader,fragmentShader:i.fragmentShader,side:Bt,blending:Xn});r.uniforms.tEquirect.value=t;const o=new xt(s,r),a=t.minFilter;return t.minFilter===hi&&(t.minFilter=Yt),new jp(1,10,this).update(e,o),t.minFilter=a,o.geometry.dispose(),o.material.dispose(),this}clear(e,t,i,s){const r=e.getRenderTarget();for(let o=0;o<6;o++)e.setRenderTarget(this,o),e.clear(t,i,s);e.setRenderTarget(r)}}const na=new z,Jp=new z,Qp=new Ne;class li{constructor(e=new z(1,0,0),t=0){this.isPlane=!0,this.normal=e,this.constant=t}set(e,t){return this.normal.copy(e),this.constant=t,this}setComponents(e,t,i,s){return this.normal.set(e,t,i),this.constant=s,this}setFromNormalAndCoplanarPoint(e,t){return this.normal.copy(e),this.constant=-t.dot(this.normal),this}setFromCoplanarPoints(e,t,i){const s=na.subVectors(i,t).cross(Jp.subVectors(e,t)).normalize();return this.setFromNormalAndCoplanarPoint(s,e),this}copy(e){return this.normal.copy(e.normal),this.constant=e.constant,this}normalize(){const e=1/this.normal.length();return this.normal.multiplyScalar(e),this.constant*=e,this}negate(){return this.constant*=-1,this.normal.negate(),this}distanceToPoint(e){return this.normal.dot(e)+this.constant}distanceToSphere(e){return this.distanceToPoint(e.center)-e.radius}projectPoint(e,t){return t.copy(e).addScaledVector(this.normal,-this.distanceToPoint(e))}intersectLine(e,t){const i=e.delta(na),s=this.normal.dot(i);if(s===0)return this.distanceToPoint(e.start)===0?t.copy(e.start):null;const r=-(e.start.dot(this.normal)+this.constant)/s;return r<0||r>1?null:t.copy(e.start).addScaledVector(i,r)}intersectsLine(e){const t=this.distanceToPoint(e.start),i=this.distanceToPoint(e.end);return t<0&&i>0||i<0&&t>0}intersectsBox(e){return e.intersectsPlane(this)}intersectsSphere(e){return e.intersectsPlane(this)}coplanarPoint(e){return e.copy(this.normal).multiplyScalar(-this.constant)}applyMatrix4(e,t){const i=t||Qp.getNormalMatrix(e),s=this.coplanarPoint(na).applyMatrix4(e),r=this.normal.applyMatrix3(i).normalize();return this.constant=-s.dot(r),this}translate(e){return this.constant-=e.dot(this.normal),this}equals(e){return e.normal.equals(this.normal)&&e.constant===this.constant}clone(){return new this.constructor().copy(this)}}const oi=new uo,cr=new z;class Kf{constructor(e=new li,t=new li,i=new li,s=new li,r=new li,o=new li){this.planes=[e,t,i,s,r,o]}set(e,t,i,s,r,o){const a=this.planes;return a[0].copy(e),a[1].copy(t),a[2].copy(i),a[3].copy(s),a[4].copy(r),a[5].copy(o),this}copy(e){const t=this.planes;for(let i=0;i<6;i++)t[i].copy(e.planes[i]);return this}setFromProjectionMatrix(e,t=Rn){const i=this.planes,s=e.elements,r=s[0],o=s[1],a=s[2],c=s[3],l=s[4],u=s[5],f=s[6],d=s[7],m=s[8],g=s[9],_=s[10],h=s[11],p=s[12],y=s[13],x=s[14],b=s[15];if(i[0].setComponents(c-r,d-l,h-m,b-p).normalize(),i[1].setComponents(c+r,d+l,h+m,b+p).normalize(),i[2].setComponents(c+o,d+u,h+g,b+y).normalize(),i[3].setComponents(c-o,d-u,h-g,b-y).normalize(),i[4].setComponents(c-a,d-f,h-_,b-x).normalize(),t===Rn)i[5].setComponents(c+a,d+f,h+_,b+x).normalize();else if(t===Gr)i[5].setComponents(a,f,_,x).normalize();else throw new Error("THREE.Frustum.setFromProjectionMatrix(): Invalid coordinate system: "+t);return this}intersectsObject(e){if(e.boundingSphere!==void 0)e.boundingSphere===null&&e.computeBoundingSphere(),oi.copy(e.boundingSphere).applyMatrix4(e.matrixWorld);else{const t=e.geometry;t.boundingSphere===null&&t.computeBoundingSphere(),oi.copy(t.boundingSphere).applyMatrix4(e.matrixWorld)}return this.intersectsSphere(oi)}intersectsSprite(e){return oi.center.set(0,0,0),oi.radius=.7071067811865476,oi.applyMatrix4(e.matrixWorld),this.intersectsSphere(oi)}intersectsSphere(e){const t=this.planes,i=e.center,s=-e.radius;for(let r=0;r<6;r++)if(t[r].distanceToPoint(i)<s)return!1;return!0}intersectsBox(e){const t=this.planes;for(let i=0;i<6;i++){const s=t[i];if(cr.x=s.normal.x>0?e.max.x:e.min.x,cr.y=s.normal.y>0?e.max.y:e.min.y,cr.z=s.normal.z>0?e.max.z:e.min.z,s.distanceToPoint(cr)<0)return!1}return!0}containsPoint(e){const t=this.planes;for(let i=0;i<6;i++)if(t[i].distanceToPoint(e)<0)return!1;return!0}clone(){return new this.constructor().copy(this)}}function jf(){let n=null,e=!1,t=null,i=null;function s(r,o){t(r,o),i=n.requestAnimationFrame(s)}return{start:function(){e!==!0&&t!==null&&(i=n.requestAnimationFrame(s),e=!0)},stop:function(){n.cancelAnimationFrame(i),e=!1},setAnimationLoop:function(r){t=r},setContext:function(r){n=r}}}function em(n){const e=new WeakMap;function t(a,c){const l=a.array,u=a.usage,f=l.byteLength,d=n.createBuffer();n.bindBuffer(c,d),n.bufferData(c,l,u),a.onUploadCallback();let m;if(l instanceof Float32Array)m=n.FLOAT;else if(l instanceof Uint16Array)a.isFloat16BufferAttribute?m=n.HALF_FLOAT:m=n.UNSIGNED_SHORT;else if(l instanceof Int16Array)m=n.SHORT;else if(l instanceof Uint32Array)m=n.UNSIGNED_INT;else if(l instanceof Int32Array)m=n.INT;else if(l instanceof Int8Array)m=n.BYTE;else if(l instanceof Uint8Array)m=n.UNSIGNED_BYTE;else if(l instanceof Uint8ClampedArray)m=n.UNSIGNED_BYTE;else throw new Error("THREE.WebGLAttributes: Unsupported buffer data format: "+l);return{buffer:d,type:m,bytesPerElement:l.BYTES_PER_ELEMENT,version:a.version,size:f}}function i(a,c,l){const u=c.array,f=c.updateRanges;if(n.bindBuffer(l,a),f.length===0)n.bufferSubData(l,0,u);else{f.sort((m,g)=>m.start-g.start);let d=0;for(let m=1;m<f.length;m++){const g=f[d],_=f[m];_.start<=g.start+g.count+1?g.count=Math.max(g.count,_.start+_.count-g.start):(++d,f[d]=_)}f.length=d+1;for(let m=0,g=f.length;m<g;m++){const _=f[m];n.bufferSubData(l,_.start*u.BYTES_PER_ELEMENT,u,_.start,_.count)}c.clearUpdateRanges()}c.onUploadCallback()}function s(a){return a.isInterleavedBufferAttribute&&(a=a.data),e.get(a)}function r(a){a.isInterleavedBufferAttribute&&(a=a.data);const c=e.get(a);c&&(n.deleteBuffer(c.buffer),e.delete(a))}function o(a,c){if(a.isInterleavedBufferAttribute&&(a=a.data),a.isGLBufferAttribute){const u=e.get(a);(!u||u.version<a.version)&&e.set(a,{buffer:a.buffer,type:a.type,bytesPerElement:a.elementSize,version:a.version});return}const l=e.get(a);if(l===void 0)e.set(a,t(a,c));else if(l.version<a.version){if(l.size!==a.array.byteLength)throw new Error("THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.");i(l.buffer,a,c),l.version=a.version}}return{get:s,remove:r,update:o}}class Fs extends Dt{constructor(e=1,t=1,i=1,s=1){super(),this.type="PlaneGeometry",this.parameters={width:e,height:t,widthSegments:i,heightSegments:s};const r=e/2,o=t/2,a=Math.floor(i),c=Math.floor(s),l=a+1,u=c+1,f=e/a,d=t/c,m=[],g=[],_=[],h=[];for(let p=0;p<u;p++){const y=p*d-o;for(let x=0;x<l;x++){const b=x*f-r;g.push(b,-y,0),_.push(0,0,1),h.push(x/a),h.push(1-p/c)}}for(let p=0;p<c;p++)for(let y=0;y<a;y++){const x=y+l*p,b=y+l*(p+1),C=y+1+l*(p+1),w=y+1+l*p;m.push(x,b,w),m.push(b,C,w)}this.setIndex(m),this.setAttribute("position",new _t(g,3)),this.setAttribute("normal",new _t(_,3)),this.setAttribute("uv",new _t(h,2))}copy(e){return super.copy(e),this.parameters=Object.assign({},e.parameters),this}static fromJSON(e){return new Fs(e.width,e.height,e.widthSegments,e.heightSegments)}}var tm=`#ifdef USE_ALPHAHASH
	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;
#endif`,nm=`#ifdef USE_ALPHAHASH
	const float ALPHA_HASH_SCALE = 0.05;
	float hash2D( vec2 value ) {
		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );
	}
	float hash3D( vec3 value ) {
		return hash2D( vec2( hash2D( value.xy ), value.z ) );
	}
	float getAlphaHashThreshold( vec3 position ) {
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);
		float lerpFactor = fract( log2( pixScale ) );
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;
		return clamp( threshold , 1.0e-6, 1.0 );
	}
#endif`,im=`#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
#endif`,sm=`#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,rm=`#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif`,om=`#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif`,am=`#ifdef USE_AOMAP
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	reflectedLight.indirectDiffuse *= ambientOcclusion;
	#if defined( USE_CLEARCOAT ) 
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_SHEEN ) 
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
	#endif
#endif`,cm=`#ifdef USE_AOMAP
	uniform sampler2D aoMap;
	uniform float aoMapIntensity;
#endif`,lm=`#ifdef USE_BATCHING
	#if ! defined( GL_ANGLE_multi_draw )
	#define gl_DrawID _gl_DrawID
	uniform int _gl_DrawID;
	#endif
	uniform highp sampler2D batchingTexture;
	uniform highp usampler2D batchingIdTexture;
	mat4 getBatchingMatrix( const in float i ) {
		int size = textureSize( batchingTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
	float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x;
		int x = i % size;
		int y = i / size;
		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );
	}
#endif
#ifdef USE_BATCHING_COLOR
	uniform sampler2D batchingColorTexture;
	vec3 getBatchingColor( const in float i ) {
		int size = textureSize( batchingColorTexture, 0 ).x;
		int j = int( i );
		int x = j % size;
		int y = j / size;
		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 ).rgb;
	}
#endif`,um=`#ifdef USE_BATCHING
	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );
#endif`,fm=`vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif`,dm=`vec3 objectNormal = vec3( normal );
#ifdef USE_TANGENT
	vec3 objectTangent = vec3( tangent.xyz );
#endif`,hm=`float G_BlinnPhong_Implicit( ) {
	return 0.25;
}
float D_BlinnPhong( const in float shininess, const in float dotNH ) {
	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );
}
vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( specularColor, 1.0, dotVH );
	float G = G_BlinnPhong_Implicit( );
	float D = D_BlinnPhong( shininess, dotNH );
	return F * ( G * D );
} // validated`,pm=`#ifdef USE_IRIDESCENCE
	const mat3 XYZ_TO_REC709 = mat3(
		 3.2404542, -0.9692660,  0.0556434,
		-1.5371385,  1.8760108, -0.2040259,
		-0.4985314,  0.0415560,  1.0572252
	);
	vec3 Fresnel0ToIor( vec3 fresnel0 ) {
		vec3 sqrtF0 = sqrt( fresnel0 );
		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );
	}
	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );
	}
	float IorToFresnel0( float transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));
	}
	vec3 evalSensitivity( float OPD, vec3 shift ) {
		float phase = 2.0 * PI * OPD * 1.0e-9;
		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );
		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );
		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );
		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );
		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );
		xyz /= 1.0685e-7;
		vec3 rgb = XYZ_TO_REC709 * xyz;
		return rgb;
	}
	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {
		vec3 I;
		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );
		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );
		float cosTheta2Sq = 1.0 - sinTheta2Sq;
		if ( cosTheta2Sq < 0.0 ) {
			return vec3( 1.0 );
		}
		float cosTheta2 = sqrt( cosTheta2Sq );
		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );
		float R12 = F_Schlick( R0, 1.0, cosTheta1 );
		float T121 = 1.0 - R12;
		float phi12 = 0.0;
		if ( iridescenceIOR < outsideIOR ) phi12 = PI;
		float phi21 = PI - phi12;
		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );
		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );
		vec3 phi23 = vec3( 0.0 );
		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;
		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;
		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;
		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;
		vec3 phi = vec3( phi21 ) + phi23;
		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );
		vec3 r123 = sqrt( R123 );
		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );
		vec3 C0 = R12 + Rs;
		I = C0;
		vec3 Cm = Rs - T121;
		for ( int m = 1; m <= 2; ++ m ) {
			Cm *= r123;
			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );
			I += Cm * Sm;
		}
		return max( I, vec3( 0.0 ) );
	}
#endif`,mm=`#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,gm=`#if NUM_CLIPPING_PLANES > 0
	vec4 plane;
	#ifdef ALPHA_TO_COVERAGE
		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
			distanceGradient = fwidth( distanceToPlane ) / 2.0;
			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			if ( clipOpacity == 0.0 ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			float unionClipOpacity = 1.0;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
				distanceGradient = fwidth( distanceToPlane ) / 2.0;
				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			}
			#pragma unroll_loop_end
			clipOpacity *= 1.0 - unionClipOpacity;
		#endif
		diffuseColor.a *= clipOpacity;
		if ( diffuseColor.a == 0.0 ) discard;
	#else
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			bool clipped = true;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;
			}
			#pragma unroll_loop_end
			if ( clipped ) discard;
		#endif
	#endif
#endif`,_m=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];
#endif`,vm=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
#endif`,xm=`#if NUM_CLIPPING_PLANES > 0
	vClipPosition = - mvPosition.xyz;
#endif`,ym=`#if defined( USE_COLOR_ALPHA )
	diffuseColor *= vColor;
#elif defined( USE_COLOR )
	diffuseColor.rgb *= vColor;
#endif`,Sm=`#if defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#elif defined( USE_COLOR )
	varying vec3 vColor;
#endif`,Mm=`#if defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	varying vec3 vColor;
#endif`,Em=`#if defined( USE_COLOR_ALPHA )
	vColor = vec4( 1.0 );
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	vColor = vec3( 1.0 );
#endif
#ifdef USE_COLOR
	vColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
	vColor.xyz *= instanceColor.xyz;
#endif
#ifdef USE_BATCHING_COLOR
	vec3 batchingColor = getBatchingColor( getIndirectIndex( gl_DrawID ) );
	vColor.xyz *= batchingColor.xyz;
#endif`,bm=`#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )
float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }
highp float rand( const in vec2 uv ) {
	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );
	return fract( sin( sn ) * c );
}
#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif
struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};
struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};
#ifdef USE_ALPHAHASH
	varying vec3 vPosition;
#endif
vec3 transformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );
}
vec3 inverseTransformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( vec4( dir, 0.0 ) * matrix ).xyz );
}
mat3 transposeMat3( const in mat3 m ) {
	mat3 tmp;
	tmp[ 0 ] = vec3( m[ 0 ].x, m[ 1 ].x, m[ 2 ].x );
	tmp[ 1 ] = vec3( m[ 0 ].y, m[ 1 ].y, m[ 2 ].y );
	tmp[ 2 ] = vec3( m[ 0 ].z, m[ 1 ].z, m[ 2 ].z );
	return tmp;
}
bool isPerspectiveMatrix( mat4 m ) {
	return m[ 2 ][ 3 ] == - 1.0;
}
vec2 equirectUv( in vec3 dir ) {
	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;
	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;
	return vec2( u, v );
}
vec3 BRDF_Lambert( const in vec3 diffuseColor ) {
	return RECIPROCAL_PI * diffuseColor;
}
vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
}
float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
} // validated`,Tm=`#ifdef ENVMAP_TYPE_CUBE_UV
	#define cubeUV_minMipLevel 4.0
	#define cubeUV_minTileSize 16.0
	float getFace( vec3 direction ) {
		vec3 absDirection = abs( direction );
		float face = - 1.0;
		if ( absDirection.x > absDirection.z ) {
			if ( absDirection.x > absDirection.y )
				face = direction.x > 0.0 ? 0.0 : 3.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		} else {
			if ( absDirection.z > absDirection.y )
				face = direction.z > 0.0 ? 2.0 : 5.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		}
		return face;
	}
	vec2 getUV( vec3 direction, float face ) {
		vec2 uv;
		if ( face == 0.0 ) {
			uv = vec2( direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 1.0 ) {
			uv = vec2( - direction.x, - direction.z ) / abs( direction.y );
		} else if ( face == 2.0 ) {
			uv = vec2( - direction.x, direction.y ) / abs( direction.z );
		} else if ( face == 3.0 ) {
			uv = vec2( - direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 4.0 ) {
			uv = vec2( - direction.x, direction.z ) / abs( direction.y );
		} else {
			uv = vec2( direction.x, direction.y ) / abs( direction.z );
		}
		return 0.5 * ( uv + 1.0 );
	}
	vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt ) {
		float face = getFace( direction );
		float filterInt = max( cubeUV_minMipLevel - mipInt, 0.0 );
		mipInt = max( mipInt, cubeUV_minMipLevel );
		float faceSize = exp2( mipInt );
		highp vec2 uv = getUV( direction, face ) * ( faceSize - 2.0 ) + 1.0;
		if ( face > 2.0 ) {
			uv.y += faceSize;
			face -= 3.0;
		}
		uv.x += face * faceSize;
		uv.x += filterInt * 3.0 * cubeUV_minTileSize;
		uv.y += 4.0 * ( exp2( CUBEUV_MAX_MIP ) - faceSize );
		uv.x *= CUBEUV_TEXEL_WIDTH;
		uv.y *= CUBEUV_TEXEL_HEIGHT;
		#ifdef texture2DGradEXT
			return texture2DGradEXT( envMap, uv, vec2( 0.0 ), vec2( 0.0 ) ).rgb;
		#else
			return texture2D( envMap, uv ).rgb;
		#endif
	}
	#define cubeUV_r0 1.0
	#define cubeUV_m0 - 2.0
	#define cubeUV_r1 0.8
	#define cubeUV_m1 - 1.0
	#define cubeUV_r4 0.4
	#define cubeUV_m4 2.0
	#define cubeUV_r5 0.305
	#define cubeUV_m5 3.0
	#define cubeUV_r6 0.21
	#define cubeUV_m6 4.0
	float roughnessToMip( float roughness ) {
		float mip = 0.0;
		if ( roughness >= cubeUV_r1 ) {
			mip = ( cubeUV_r0 - roughness ) * ( cubeUV_m1 - cubeUV_m0 ) / ( cubeUV_r0 - cubeUV_r1 ) + cubeUV_m0;
		} else if ( roughness >= cubeUV_r4 ) {
			mip = ( cubeUV_r1 - roughness ) * ( cubeUV_m4 - cubeUV_m1 ) / ( cubeUV_r1 - cubeUV_r4 ) + cubeUV_m1;
		} else if ( roughness >= cubeUV_r5 ) {
			mip = ( cubeUV_r4 - roughness ) * ( cubeUV_m5 - cubeUV_m4 ) / ( cubeUV_r4 - cubeUV_r5 ) + cubeUV_m4;
		} else if ( roughness >= cubeUV_r6 ) {
			mip = ( cubeUV_r5 - roughness ) * ( cubeUV_m6 - cubeUV_m5 ) / ( cubeUV_r5 - cubeUV_r6 ) + cubeUV_m5;
		} else {
			mip = - 2.0 * log2( 1.16 * roughness );		}
		return mip;
	}
	vec4 textureCubeUV( sampler2D envMap, vec3 sampleDir, float roughness ) {
		float mip = clamp( roughnessToMip( roughness ), cubeUV_m0, CUBEUV_MAX_MIP );
		float mipF = fract( mip );
		float mipInt = floor( mip );
		vec3 color0 = bilinearCubeUV( envMap, sampleDir, mipInt );
		if ( mipF == 0.0 ) {
			return vec4( color0, 1.0 );
		} else {
			vec3 color1 = bilinearCubeUV( envMap, sampleDir, mipInt + 1.0 );
			return vec4( mix( color0, color1, mipF ), 1.0 );
		}
	}
#endif`,Am=`vec3 transformedNormal = objectNormal;
#ifdef USE_TANGENT
	vec3 transformedTangent = objectTangent;
#endif
#ifdef USE_BATCHING
	mat3 bm = mat3( batchingMatrix );
	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );
	transformedNormal = bm * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = bm * transformedTangent;
	#endif
#endif
#ifdef USE_INSTANCING
	mat3 im = mat3( instanceMatrix );
	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );
	transformedNormal = im * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = im * transformedTangent;
	#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
	transformedNormal = - transformedNormal;
#endif
#ifdef USE_TANGENT
	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;
	#ifdef FLIP_SIDED
		transformedTangent = - transformedTangent;
	#endif
#endif`,wm=`#ifdef USE_DISPLACEMENTMAP
	uniform sampler2D displacementMap;
	uniform float displacementScale;
	uniform float displacementBias;
#endif`,Cm=`#ifdef USE_DISPLACEMENTMAP
	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );
#endif`,Rm=`#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	totalEmissiveRadiance *= emissiveColor.rgb;
#endif`,Im=`#ifdef USE_EMISSIVEMAP
	uniform sampler2D emissiveMap;
#endif`,Pm="gl_FragColor = linearToOutputTexel( gl_FragColor );",Dm=`
const mat3 LINEAR_SRGB_TO_LINEAR_DISPLAY_P3 = mat3(
	vec3( 0.8224621, 0.177538, 0.0 ),
	vec3( 0.0331941, 0.9668058, 0.0 ),
	vec3( 0.0170827, 0.0723974, 0.9105199 )
);
const mat3 LINEAR_DISPLAY_P3_TO_LINEAR_SRGB = mat3(
	vec3( 1.2249401, - 0.2249404, 0.0 ),
	vec3( - 0.0420569, 1.0420571, 0.0 ),
	vec3( - 0.0196376, - 0.0786361, 1.0982735 )
);
vec4 LinearSRGBToLinearDisplayP3( in vec4 value ) {
	return vec4( value.rgb * LINEAR_SRGB_TO_LINEAR_DISPLAY_P3, value.a );
}
vec4 LinearDisplayP3ToLinearSRGB( in vec4 value ) {
	return vec4( value.rgb * LINEAR_DISPLAY_P3_TO_LINEAR_SRGB, value.a );
}
vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,Lm=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vec3 cameraToFrag;
		if ( isOrthographic ) {
			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToFrag = normalize( vWorldPosition - cameraPosition );
		}
		vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vec3 reflectVec = reflect( cameraToFrag, worldNormal );
		#else
			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );
		#endif
	#else
		vec3 reflectVec = vReflect;
	#endif
	#ifdef ENVMAP_TYPE_CUBE
		vec4 envColor = textureCube( envMap, envMapRotation * vec3( flipEnvMap * reflectVec.x, reflectVec.yz ) );
	#else
		vec4 envColor = vec4( 0.0 );
	#endif
	#ifdef ENVMAP_BLENDING_MULTIPLY
		outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );
	#elif defined( ENVMAP_BLENDING_MIX )
		outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );
	#elif defined( ENVMAP_BLENDING_ADD )
		outgoingLight += envColor.xyz * specularStrength * reflectivity;
	#endif
#endif`,Um=`#ifdef USE_ENVMAP
	uniform float envMapIntensity;
	uniform float flipEnvMap;
	uniform mat3 envMapRotation;
	#ifdef ENVMAP_TYPE_CUBE
		uniform samplerCube envMap;
	#else
		uniform sampler2D envMap;
	#endif
	
#endif`,Nm=`#ifdef USE_ENVMAP
	uniform float reflectivity;
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif
#endif`,Om=`#ifdef USE_ENVMAP
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		
		varying vec3 vWorldPosition;
	#else
		varying vec3 vReflect;
		uniform float refractionRatio;
	#endif
#endif`,Fm=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vWorldPosition = worldPosition.xyz;
	#else
		vec3 cameraToVertex;
		if ( isOrthographic ) {
			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );
		}
		vec3 worldNormal = inverseTransformDirection( transformedNormal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vReflect = reflect( cameraToVertex, worldNormal );
		#else
			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );
		#endif
	#endif
#endif`,Bm=`#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
#endif`,km=`#ifdef USE_FOG
	varying float vFogDepth;
#endif`,Hm=`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`,zm=`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`,Gm=`#ifdef USE_GRADIENTMAP
	uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
	float dotNL = dot( normal, lightDirection );
	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
	#ifdef USE_GRADIENTMAP
		return vec3( texture2D( gradientMap, coord ).r );
	#else
		vec2 fw = fwidth( coord ) * 0.5;
		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );
	#endif
}`,Vm=`#ifdef USE_LIGHTMAP
	uniform sampler2D lightMap;
	uniform float lightMapIntensity;
#endif`,Wm=`LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;`,Xm=`varying vec3 vViewPosition;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert`,Ym=`uniform bool receiveShadow;
uniform vec3 ambientLightColor;
#if defined( USE_LIGHT_PROBES )
	uniform vec3 lightProbe[ 9 ];
#endif
vec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {
	float x = normal.x, y = normal.y, z = normal.z;
	vec3 result = shCoefficients[ 0 ] * 0.886227;
	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;
	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;
	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;
	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;
	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;
	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;
	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );
	return result;
}
vec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {
	vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );
	return irradiance;
}
vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {
	vec3 irradiance = ambientLightColor;
	return irradiance;
}
float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
	if ( cutoffDistance > 0.0 ) {
		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
	}
	return distanceFalloff;
}
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
	return smoothstep( coneCosine, penumbraCosine, angleCosine );
}
#if NUM_DIR_LIGHTS > 0
	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};
	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;
	}
#endif
#if NUM_POINT_LIGHTS > 0
	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};
	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );
		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );
	}
#endif
#if NUM_SPOT_LIGHTS > 0
	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};
	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = spotLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float angleCos = dot( light.direction, spotLight.direction );
		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );
		if ( spotAttenuation > 0.0 ) {
			float lightDistance = length( lVector );
			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );
		} else {
			light.color = vec3( 0.0 );
			light.visible = false;
		}
	}
#endif
#if NUM_RECT_AREA_LIGHTS > 0
	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};
	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;
	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];
#endif
#if NUM_HEMI_LIGHTS > 0
	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};
	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];
	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {
		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;
		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );
		return irradiance;
	}
#endif`,$m=`#ifdef USE_ENVMAP
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );
			return PI * envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 reflectVec = reflect( - viewDir, normal );
			reflectVec = normalize( mix( reflectVec, normal, roughness * roughness) );
			reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
			return envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	#ifdef USE_ANISOTROPY
		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
			#ifdef ENVMAP_TYPE_CUBE_UV
				vec3 bentNormal = cross( bitangent, viewDir );
				bentNormal = normalize( cross( bentNormal, bitangent ) );
				bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
				return getIBLRadiance( viewDir, bentNormal, roughness );
			#else
				return vec3( 0.0 );
			#endif
		}
	#endif
#endif`,qm=`ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;`,Km=`varying vec3 vViewPosition;
struct ToonMaterial {
	vec3 diffuseColor;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Toon
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon`,jm=`BlinnPhongMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularColor = specular;
material.specularShininess = shininess;
material.specularStrength = specularStrength;`,Zm=`varying vec3 vViewPosition;
struct BlinnPhongMaterial {
	vec3 diffuseColor;
	vec3 specularColor;
	float specularShininess;
	float specularStrength;
};
void RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;
}
void RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_BlinnPhong
#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong`,Jm=`PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb * ( 1.0 - metalnessFactor );
vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );
material.roughness = max( roughnessFactor, 0.0525 );material.roughness += geometryRoughness;
material.roughness = min( material.roughness, 1.0 );
#ifdef IOR
	material.ior = ior;
	#ifdef USE_SPECULAR
		float specularIntensityFactor = specularIntensity;
		vec3 specularColorFactor = specularColor;
		#ifdef USE_SPECULAR_COLORMAP
			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;
		#endif
		#ifdef USE_SPECULAR_INTENSITYMAP
			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;
		#endif
		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );
	#else
		float specularIntensityFactor = 1.0;
		vec3 specularColorFactor = vec3( 1.0 );
		material.specularF90 = 1.0;
	#endif
	material.specularColor = mix( min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor, diffuseColor.rgb, metalnessFactor );
#else
	material.specularColor = mix( vec3( 0.04 ), diffuseColor.rgb, metalnessFactor );
	material.specularF90 = 1.0;
#endif
#ifdef USE_CLEARCOAT
	material.clearcoat = clearcoat;
	material.clearcoatRoughness = clearcoatRoughness;
	material.clearcoatF0 = vec3( 0.04 );
	material.clearcoatF90 = 1.0;
	#ifdef USE_CLEARCOATMAP
		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;
	#endif
	#ifdef USE_CLEARCOAT_ROUGHNESSMAP
		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;
	#endif
	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.0525 );
	material.clearcoatRoughness += geometryRoughness;
	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#endif
#ifdef USE_DISPERSION
	material.dispersion = dispersion;
#endif
#ifdef USE_IRIDESCENCE
	material.iridescence = iridescence;
	material.iridescenceIOR = iridescenceIOR;
	#ifdef USE_IRIDESCENCEMAP
		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;
	#endif
	#ifdef USE_IRIDESCENCE_THICKNESSMAP
		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;
	#else
		material.iridescenceThickness = iridescenceThicknessMaximum;
	#endif
#endif
#ifdef USE_SHEEN
	material.sheenColor = sheenColor;
	#ifdef USE_SHEEN_COLORMAP
		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;
	#endif
	material.sheenRoughness = clamp( sheenRoughness, 0.07, 1.0 );
	#ifdef USE_SHEEN_ROUGHNESSMAP
		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;
	#endif
#endif
#ifdef USE_ANISOTROPY
	#ifdef USE_ANISOTROPYMAP
		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );
		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;
		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;
	#else
		vec2 anisotropyV = anisotropyVector;
	#endif
	material.anisotropy = length( anisotropyV );
	if( material.anisotropy == 0.0 ) {
		anisotropyV = vec2( 1.0, 0.0 );
	} else {
		anisotropyV /= material.anisotropy;
		material.anisotropy = saturate( material.anisotropy );
	}
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;
	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;
#endif`,Qm=`struct PhysicalMaterial {
	vec3 diffuseColor;
	float roughness;
	vec3 specularColor;
	float specularF90;
	float dispersion;
	#ifdef USE_CLEARCOAT
		float clearcoat;
		float clearcoatRoughness;
		vec3 clearcoatF0;
		float clearcoatF90;
	#endif
	#ifdef USE_IRIDESCENCE
		float iridescence;
		float iridescenceIOR;
		float iridescenceThickness;
		vec3 iridescenceFresnel;
		vec3 iridescenceF0;
	#endif
	#ifdef USE_SHEEN
		vec3 sheenColor;
		float sheenRoughness;
	#endif
	#ifdef IOR
		float ior;
	#endif
	#ifdef USE_TRANSMISSION
		float transmission;
		float transmissionAlpha;
		float thickness;
		float attenuationDistance;
		vec3 attenuationColor;
	#endif
	#ifdef USE_ANISOTROPY
		float anisotropy;
		float alphaT;
		vec3 anisotropyT;
		vec3 anisotropyB;
	#endif
};
vec3 clearcoatSpecularDirect = vec3( 0.0 );
vec3 clearcoatSpecularIndirect = vec3( 0.0 );
vec3 sheenSpecularDirect = vec3( 0.0 );
vec3 sheenSpecularIndirect = vec3(0.0 );
vec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {
    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );
    float x2 = x * x;
    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );
    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );
}
float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
	float a2 = pow2( alpha );
	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
	return 0.5 / max( gv + gl, EPSILON );
}
float D_GGX( const in float alpha, const in float dotNH ) {
	float a2 = pow2( alpha );
	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
	return RECIPROCAL_PI * a2 / pow2( denom );
}
#ifdef USE_ANISOTROPY
	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {
		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );
		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );
		float v = 0.5 / ( gv + gl );
		return saturate(v);
	}
	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {
		float a2 = alphaT * alphaB;
		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );
		highp float v2 = dot( v, v );
		float w2 = a2 / v2;
		return RECIPROCAL_PI * a2 * pow2 ( w2 );
	}
#endif
#ifdef USE_CLEARCOAT
	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {
		vec3 f0 = material.clearcoatF0;
		float f90 = material.clearcoatF90;
		float roughness = material.clearcoatRoughness;
		float alpha = pow2( roughness );
		vec3 halfDir = normalize( lightDir + viewDir );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float dotNH = saturate( dot( normal, halfDir ) );
		float dotVH = saturate( dot( viewDir, halfDir ) );
		vec3 F = F_Schlick( f0, f90, dotVH );
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
		return F * ( V * D );
	}
#endif
vec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {
	vec3 f0 = material.specularColor;
	float f90 = material.specularF90;
	float roughness = material.roughness;
	float alpha = pow2( roughness );
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( f0, f90, dotVH );
	#ifdef USE_IRIDESCENCE
		F = mix( F, material.iridescenceFresnel, material.iridescence );
	#endif
	#ifdef USE_ANISOTROPY
		float dotTL = dot( material.anisotropyT, lightDir );
		float dotTV = dot( material.anisotropyT, viewDir );
		float dotTH = dot( material.anisotropyT, halfDir );
		float dotBL = dot( material.anisotropyB, lightDir );
		float dotBV = dot( material.anisotropyB, viewDir );
		float dotBH = dot( material.anisotropyB, halfDir );
		float V = V_GGX_SmithCorrelated_Anisotropic( material.alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );
		float D = D_GGX_Anisotropic( material.alphaT, alpha, dotNH, dotTH, dotBH );
	#else
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
	#endif
	return F * ( V * D );
}
vec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {
	const float LUT_SIZE = 64.0;
	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;
	const float LUT_BIAS = 0.5 / LUT_SIZE;
	float dotNV = saturate( dot( N, V ) );
	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );
	uv = uv * LUT_SCALE + LUT_BIAS;
	return uv;
}
float LTC_ClippedSphereFormFactor( const in vec3 f ) {
	float l = length( f );
	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );
}
vec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {
	float x = dot( v1, v2 );
	float y = abs( x );
	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
	float b = 3.4175940 + ( 4.1616724 + y ) * y;
	float v = a / b;
	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
	return cross( v1, v2 ) * theta_sintheta;
}
vec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {
	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];
	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];
	vec3 lightNormal = cross( v1, v2 );
	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );
	vec3 T1, T2;
	T1 = normalize( V - N * dot( V, N ) );
	T2 = - cross( N, T1 );
	mat3 mat = mInv * transposeMat3( mat3( T1, T2, N ) );
	vec3 coords[ 4 ];
	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );
	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );
	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );
	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );
	coords[ 0 ] = normalize( coords[ 0 ] );
	coords[ 1 ] = normalize( coords[ 1 ] );
	coords[ 2 ] = normalize( coords[ 2 ] );
	coords[ 3 ] = normalize( coords[ 3 ] );
	vec3 vectorFormFactor = vec3( 0.0 );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );
	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );
	return vec3( result );
}
#if defined( USE_SHEEN )
float D_Charlie( float roughness, float dotNH ) {
	float alpha = pow2( roughness );
	float invAlpha = 1.0 / alpha;
	float cos2h = dotNH * dotNH;
	float sin2h = max( 1.0 - cos2h, 0.0078125 );
	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float V_Neubelt( float dotNV, float dotNL ) {
	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );
}
vec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float D = D_Charlie( sheenRoughness, dotNH );
	float V = V_Neubelt( dotNV, dotNL );
	return sheenColor * ( D * V );
}
#endif
float IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	float r2 = roughness * roughness;
	float a = roughness < 0.25 ? -339.2 * r2 + 161.4 * roughness - 25.9 : -8.48 * r2 + 14.3 * roughness - 9.95;
	float b = roughness < 0.25 ? 44.0 * r2 - 23.7 * roughness + 3.26 : 1.97 * r2 - 3.27 * roughness + 0.72;
	float DG = exp( a * dotNV + b ) + ( roughness < 0.25 ? 0.0 : 0.1 * ( roughness - 0.25 ) );
	return saturate( DG * RECIPROCAL_PI );
}
vec2 DFGApprox( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	const vec4 c0 = vec4( - 1, - 0.0275, - 0.572, 0.022 );
	const vec4 c1 = vec4( 1, 0.0425, 1.04, - 0.04 );
	vec4 r = roughness * c0 + c1;
	float a004 = min( r.x * r.x, exp2( - 9.28 * dotNV ) ) * r.x + r.y;
	vec2 fab = vec2( - 1.04, 1.04 ) * a004 + r.zw;
	return fab;
}
vec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {
	vec2 fab = DFGApprox( normal, viewDir, roughness );
	return specularColor * fab.x + specularF90 * fab.y;
}
#ifdef USE_IRIDESCENCE
void computeMultiscatteringIridescence( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {
#else
void computeMultiscattering( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {
#endif
	vec2 fab = DFGApprox( normal, viewDir, roughness );
	#ifdef USE_IRIDESCENCE
		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );
	#else
		vec3 Fr = specularColor;
	#endif
	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;
	float Ess = fab.x + fab.y;
	float Ems = 1.0 - Ess;
	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );
	singleScatter += FssEss;
	multiScatter += Fms * Ems;
}
#if NUM_RECT_AREA_LIGHTS > 0
	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
		vec3 normal = geometryNormal;
		vec3 viewDir = geometryViewDir;
		vec3 position = geometryPosition;
		vec3 lightPos = rectAreaLight.position;
		vec3 halfWidth = rectAreaLight.halfWidth;
		vec3 halfHeight = rectAreaLight.halfHeight;
		vec3 lightColor = rectAreaLight.color;
		float roughness = material.roughness;
		vec3 rectCoords[ 4 ];
		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;
		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;
		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;
		vec2 uv = LTC_Uv( normal, viewDir, roughness );
		vec4 t1 = texture2D( ltc_1, uv );
		vec4 t2 = texture2D( ltc_2, uv );
		mat3 mInv = mat3(
			vec3( t1.x, 0, t1.y ),
			vec3(    0, 1,    0 ),
			vec3( t1.z, 0, t1.w )
		);
		vec3 fresnel = ( material.specularColor * t2.x + ( vec3( 1.0 ) - material.specularColor ) * t2.y );
		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );
		reflectedLight.directDiffuse += lightColor * material.diffuseColor * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );
	}
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef USE_CLEARCOAT
		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );
		vec3 ccIrradiance = dotNLcc * directLight.color;
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
	#endif
	reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
	#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularIndirect += irradiance * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
	#endif
	vec3 singleScattering = vec3( 0.0 );
	vec3 multiScattering = vec3( 0.0 );
	vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.iridescence, material.iridescenceFresnel, material.roughness, singleScattering, multiScattering );
	#else
		computeMultiscattering( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.roughness, singleScattering, multiScattering );
	#endif
	vec3 totalScattering = singleScattering + multiScattering;
	vec3 diffuse = material.diffuseColor * ( 1.0 - max( max( totalScattering.r, totalScattering.g ), totalScattering.b ) );
	reflectedLight.indirectSpecular += radiance * singleScattering;
	reflectedLight.indirectSpecular += multiScattering * cosineWeightedIrradiance;
	reflectedLight.indirectDiffuse += diffuse * cosineWeightedIrradiance;
}
#define RE_Direct				RE_Direct_Physical
#define RE_Direct_RectArea		RE_Direct_RectArea_Physical
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical
#define RE_IndirectSpecular		RE_IndirectSpecular_Physical
float computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {
	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );
}`,eg=`
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		material.iridescenceFresnel = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, dotNVi );
	}
#endif
IncidentLight directLight;
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if defined( RE_IndirectDiffuse )
	vec3 iblIrradiance = vec3( 0.0 );
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if defined( USE_LIGHT_PROBES )
		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );
	#endif
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
#endif
#if defined( RE_IndirectSpecular )
	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );
#endif`,tg=`#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
		iblIrradiance += getIBLIrradiance( geometryNormal );
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,ng=`#if defined( RE_IndirectDiffuse )
	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#if defined( RE_IndirectSpecular )
	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif`,ig=`#if defined( USE_LOGDEPTHBUF )
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
#endif`,sg=`#if defined( USE_LOGDEPTHBUF )
	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,rg=`#ifdef USE_LOGDEPTHBUF
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,og=`#ifdef USE_LOGDEPTHBUF
	vFragDepth = 1.0 + gl_Position.w;
	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );
#endif`,ag=`#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = vec4( mix( pow( sampledDiffuseColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), sampledDiffuseColor.rgb * 0.0773993808, vec3( lessThanEqual( sampledDiffuseColor.rgb, vec3( 0.04045 ) ) ) ), sampledDiffuseColor.w );
	
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`,cg=`#ifdef USE_MAP
	uniform sampler2D map;
#endif`,lg=`#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
	#if defined( USE_POINTS_UV )
		vec2 uv = vUv;
	#else
		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;
	#endif
#endif
#ifdef USE_MAP
	diffuseColor *= texture2D( map, uv );
#endif
#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, uv ).g;
#endif`,ug=`#if defined( USE_POINTS_UV )
	varying vec2 vUv;
#else
	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
		uniform mat3 uvTransform;
	#endif
#endif
#ifdef USE_MAP
	uniform sampler2D map;
#endif
#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,fg=`float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	metalnessFactor *= texelMetalness.b;
#endif`,dg=`#ifdef USE_METALNESSMAP
	uniform sampler2D metalnessMap;
#endif`,hg=`#ifdef USE_INSTANCING_MORPH
	float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;
	}
#endif`,pg=`#if defined( USE_MORPHCOLORS )
	vColor *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		#if defined( USE_COLOR_ALPHA )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];
		#elif defined( USE_COLOR )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];
		#endif
	}
#endif`,mg=`#ifdef USE_MORPHNORMALS
	objectNormal *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,gg=`#ifdef USE_MORPHTARGETS
	#ifndef USE_INSTANCING_MORPH
		uniform float morphTargetBaseInfluence;
		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	#endif
	uniform sampler2DArray morphTargetsTexture;
	uniform ivec2 morphTargetsTextureSize;
	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {
		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;
		int y = texelIndex / morphTargetsTextureSize.x;
		int x = texelIndex - y * morphTargetsTextureSize.x;
		ivec3 morphUV = ivec3( x, y, morphTargetIndex );
		return texelFetch( morphTargetsTexture, morphUV, 0 );
	}
#endif`,_g=`#ifdef USE_MORPHTARGETS
	transformed *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,vg=`float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );
#else
	vec3 normal = normalize( vNormal );
	#ifdef DOUBLE_SIDED
		normal *= faceDirection;
	#endif
#endif
#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )
	#ifdef USE_TANGENT
		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);
	#endif
	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;
	#endif
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	#ifdef USE_TANGENT
		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );
	#endif
	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;
	#endif
#endif
vec3 nonPerturbedNormal = normal;`,xg=`#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	mapN.xy *= normalScale;
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,yg=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Sg=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Mg=`#ifndef FLAT_SHADED
	vNormal = normalize( transformedNormal );
	#ifdef USE_TANGENT
		vTangent = normalize( transformedTangent );
		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );
	#endif
#endif`,Eg=`#ifdef USE_NORMALMAP
	uniform sampler2D normalMap;
	uniform vec2 normalScale;
#endif
#ifdef USE_NORMALMAP_OBJECTSPACE
	uniform mat3 normalMatrix;
#endif
#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )
	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {
		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );
		vec3 N = surf_norm;
		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );
		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );
		return mat3( T * scale, B * scale, N );
	}
#endif`,bg=`#ifdef USE_CLEARCOAT
	vec3 clearcoatNormal = nonPerturbedNormal;
#endif`,Tg=`#ifdef USE_CLEARCOAT_NORMALMAP
	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;
	clearcoatNormal = normalize( tbn2 * clearcoatMapN );
#endif`,Ag=`#ifdef USE_CLEARCOATMAP
	uniform sampler2D clearcoatMap;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform sampler2D clearcoatNormalMap;
	uniform vec2 clearcoatNormalScale;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform sampler2D clearcoatRoughnessMap;
#endif`,wg=`#ifdef USE_IRIDESCENCEMAP
	uniform sampler2D iridescenceMap;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform sampler2D iridescenceThicknessMap;
#endif`,Cg=`#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif
#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`,Rg=`vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}
vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}
const float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;
const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );
const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );
vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}
vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}
vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}
float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}
float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}
float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}
vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}
vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}
float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	return ( viewZ + near ) / ( near - far );
}
float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	return depth * ( near - far ) - near;
}
float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}
float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	return ( near * far ) / ( ( far - near ) * depth - far );
}`,Ig=`#ifdef PREMULTIPLIED_ALPHA
	gl_FragColor.rgb *= gl_FragColor.a;
#endif`,Pg=`vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,Dg=`#ifdef DITHERING
	gl_FragColor.rgb = dithering( gl_FragColor.rgb );
#endif`,Lg=`#ifdef DITHERING
	vec3 dithering( vec3 color ) {
		float grid_position = rand( gl_FragCoord.xy );
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );
		return color + dither_shift_RGB;
	}
#endif`,Ug=`float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	roughnessFactor *= texelRoughness.g;
#endif`,Ng=`#ifdef USE_ROUGHNESSMAP
	uniform sampler2D roughnessMap;
#endif`,Og=`#if NUM_SPOT_LIGHT_COORDS > 0
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#if NUM_SPOT_LIGHT_MAPS > 0
	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform sampler2D pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
	float texture2DCompare( sampler2D depths, vec2 uv, float compare ) {
		return step( compare, unpackRGBAToDepth( texture2D( depths, uv ) ) );
	}
	vec2 texture2DDistribution( sampler2D shadow, vec2 uv ) {
		return unpackRGBATo2Half( texture2D( shadow, uv ) );
	}
	float VSMShadow (sampler2D shadow, vec2 uv, float compare ){
		float occlusion = 1.0;
		vec2 distribution = texture2DDistribution( shadow, uv );
		float hard_shadow = step( compare , distribution.x );
		if (hard_shadow != 1.0 ) {
			float distance = compare - distribution.x ;
			float variance = max( 0.00000, distribution.y * distribution.y );
			float softness_probability = variance / (variance + distance * distance );			softness_probability = clamp( ( softness_probability - 0.3 ) / ( 0.95 - 0.3 ), 0.0, 1.0 );			occlusion = clamp( max( hard_shadow, softness_probability ), 0.0, 1.0 );
		}
		return occlusion;
	}
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		float shadow = 1.0;
		shadowCoord.xyz /= shadowCoord.w;
		shadowCoord.z += shadowBias;
		bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
		bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
		if ( frustumTest ) {
		#if defined( SHADOWMAP_TYPE_PCF )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx0 = - texelSize.x * shadowRadius;
			float dy0 = - texelSize.y * shadowRadius;
			float dx1 = + texelSize.x * shadowRadius;
			float dy1 = + texelSize.y * shadowRadius;
			float dx2 = dx0 / 2.0;
			float dy2 = dy0 / 2.0;
			float dx3 = dx1 / 2.0;
			float dy3 = dy1 / 2.0;
			shadow = (
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy1 ), shadowCoord.z )
			) * ( 1.0 / 17.0 );
		#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx = texelSize.x;
			float dy = texelSize.y;
			vec2 uv = shadowCoord.xy;
			vec2 f = fract( uv * shadowMapSize + 0.5 );
			uv -= f * texelSize;
			shadow = (
				texture2DCompare( shadowMap, uv, shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( dx, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( 0.0, dy ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, 0.0 ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 0.0 ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, dy ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( 0.0, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 0.0, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( texture2DCompare( shadowMap, uv + vec2( dx, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( dx, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( mix( texture2DCompare( shadowMap, uv + vec2( -dx, -dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, -dy ), shadowCoord.z ),
						  f.x ),
					 mix( texture2DCompare( shadowMap, uv + vec2( -dx, 2.0 * dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 2.0 * dy ), shadowCoord.z ),
						  f.x ),
					 f.y )
			) * ( 1.0 / 9.0 );
		#elif defined( SHADOWMAP_TYPE_VSM )
			shadow = VSMShadow( shadowMap, shadowCoord.xy, shadowCoord.z );
		#else
			shadow = texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );
		#endif
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	vec2 cubeToUV( vec3 v, float texelSizeY ) {
		vec3 absV = abs( v );
		float scaleToCube = 1.0 / max( absV.x, max( absV.y, absV.z ) );
		absV *= scaleToCube;
		v *= scaleToCube * ( 1.0 - 2.0 * texelSizeY );
		vec2 planar = v.xy;
		float almostATexel = 1.5 * texelSizeY;
		float almostOne = 1.0 - almostATexel;
		if ( absV.z >= almostOne ) {
			if ( v.z > 0.0 )
				planar.x = 4.0 - v.x;
		} else if ( absV.x >= almostOne ) {
			float signX = sign( v.x );
			planar.x = v.z * signX + 2.0 * signX;
		} else if ( absV.y >= almostOne ) {
			float signY = sign( v.y );
			planar.x = v.x + 2.0 * signY + 2.0;
			planar.y = v.z * signY - 2.0;
		}
		return vec2( 0.125, 0.25 ) * planar + vec2( 0.375, 0.75 );
	}
	float getPointShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		
		float lightToPositionLength = length( lightToPosition );
		if ( lightToPositionLength - shadowCameraFar <= 0.0 && lightToPositionLength - shadowCameraNear >= 0.0 ) {
			float dp = ( lightToPositionLength - shadowCameraNear ) / ( shadowCameraFar - shadowCameraNear );			dp += shadowBias;
			vec3 bd3D = normalize( lightToPosition );
			vec2 texelSize = vec2( 1.0 ) / ( shadowMapSize * vec2( 4.0, 2.0 ) );
			#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT ) || defined( SHADOWMAP_TYPE_VSM )
				vec2 offset = vec2( - 1, 1 ) * shadowRadius * texelSize.y;
				shadow = (
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxx, texelSize.y ), dp )
				) * ( 1.0 / 9.0 );
			#else
				shadow = texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp );
			#endif
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
#endif`,Fg=`#if NUM_SPOT_LIGHT_COORDS > 0
	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
#endif`,Bg=`#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )
	vec3 shadowWorldNormal = inverseTransformDirection( transformedNormal, viewMatrix );
	vec4 shadowWorldPosition;
#endif
#if defined( USE_SHADOWMAP )
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );
			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );
			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`,kg=`float getShadowMask() {
	float shadow = 1.0;
	#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		directionalLight = directionalLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotLight = spotLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
		pointLight = pointLightShadows[ i ];
		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#endif
	return shadow;
}`,Hg=`#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = getBoneMatrix( skinIndex.y );
	mat4 boneMatZ = getBoneMatrix( skinIndex.z );
	mat4 boneMatW = getBoneMatrix( skinIndex.w );
#endif`,zg=`#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif`,Gg=`#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = vec4( 0.0 );
	skinned += boneMatX * skinVertex * skinWeight.x;
	skinned += boneMatY * skinVertex * skinWeight.y;
	skinned += boneMatZ * skinVertex * skinWeight.z;
	skinned += boneMatW * skinVertex * skinWeight.w;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`,Vg=`#ifdef USE_SKINNING
	mat4 skinMatrix = mat4( 0.0 );
	skinMatrix += skinWeight.x * boneMatX;
	skinMatrix += skinWeight.y * boneMatY;
	skinMatrix += skinWeight.z * boneMatZ;
	skinMatrix += skinWeight.w * boneMatW;
	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
	#ifdef USE_TANGENT
		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
	#endif
#endif`,Wg=`float specularStrength;
#ifdef USE_SPECULARMAP
	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;
#else
	specularStrength = 1.0;
#endif`,Xg=`#ifdef USE_SPECULARMAP
	uniform sampler2D specularMap;
#endif`,Yg=`#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,$g=`#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
vec3 LinearToneMapping( vec3 color ) {
	return saturate( toneMappingExposure * color );
}
vec3 ReinhardToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );
}
vec3 CineonToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );
}
vec3 RRTAndODTFit( vec3 v ) {
	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;
}
vec3 ACESFilmicToneMapping( vec3 color ) {
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);
	color *= toneMappingExposure / 0.6;
	color = ACESInputMat * color;
	color = RRTAndODTFit( color );
	color = ACESOutputMat * color;
	return saturate( color );
}
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);
const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);
vec3 agxDefaultContrastApprox( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;
}
vec3 AgXToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	color = clamp( color, 0.0, 1.0 );
	return color;
}
vec3 NeutralToneMapping( vec3 color ) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min( color.r, min( color.g, color.b ) );
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak < StartCompression ) return color;
	float d = 1. - StartCompression;
	float newPeak = 1. - d * d / ( peak + d - StartCompression );
	color *= newPeak / peak;
	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
	return mix( color, vec3( newPeak ), g );
}
vec3 CustomToneMapping( vec3 color ) { return color; }`,qg=`#ifdef USE_TRANSMISSION
	material.transmission = transmission;
	material.transmissionAlpha = 1.0;
	material.thickness = thickness;
	material.attenuationDistance = attenuationDistance;
	material.attenuationColor = attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
	#endif
	#ifdef USE_THICKNESSMAP
		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;
	#endif
	vec3 pos = vWorldPosition;
	vec3 v = normalize( cameraPosition - pos );
	vec3 n = inverseTransformDirection( normal, viewMatrix );
	vec4 transmitted = getIBLVolumeRefraction(
		n, v, material.roughness, material.diffuseColor, material.specularColor, material.specularF90,
		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,
		material.attenuationColor, material.attenuationDistance );
	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );
	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );
#endif`,Kg=`#ifdef USE_TRANSMISSION
	uniform float transmission;
	uniform float thickness;
	uniform float attenuationDistance;
	uniform vec3 attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		uniform sampler2D transmissionMap;
	#endif
	#ifdef USE_THICKNESSMAP
		uniform sampler2D thicknessMap;
	#endif
	uniform vec2 transmissionSamplerSize;
	uniform sampler2D transmissionSamplerMap;
	uniform mat4 modelMatrix;
	uniform mat4 projectionMatrix;
	varying vec3 vWorldPosition;
	float w0( float a ) {
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );
	}
	float w1( float a ) {
		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );
	}
	float w2( float a ){
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );
	}
	float w3( float a ) {
		return ( 1.0 / 6.0 ) * ( a * a * a );
	}
	float g0( float a ) {
		return w0( a ) + w1( a );
	}
	float g1( float a ) {
		return w2( a ) + w3( a );
	}
	float h0( float a ) {
		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );
	}
	float h1( float a ) {
		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );
	}
	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {
		uv = uv * texelSize.zw + 0.5;
		vec2 iuv = floor( uv );
		vec2 fuv = fract( uv );
		float g0x = g0( fuv.x );
		float g1x = g1( fuv.x );
		float h0x = h0( fuv.x );
		float h1x = h1( fuv.x );
		float h0y = h0( fuv.y );
		float h1y = h1( fuv.y );
		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +
			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );
	}
	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {
		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );
		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );
		vec2 fLodSizeInv = 1.0 / fLodSize;
		vec2 cLodSizeInv = 1.0 / cLodSize;
		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );
		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );
		return mix( fSample, cSample, fract( lod ) );
	}
	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {
		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );
		vec3 modelScale;
		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );
		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );
		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );
		return normalize( refractionVector ) * thickness * modelScale;
	}
	float applyIorToRoughness( const in float roughness, const in float ior ) {
		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
	}
	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );
	}
	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {
		if ( isinf( attenuationDistance ) ) {
			return vec3( 1.0 );
		} else {
			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;
			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;
		}
	}
	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,
		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,
		const in vec3 attenuationColor, const in float attenuationDistance ) {
		vec4 transmittedLight;
		vec3 transmittance;
		#ifdef USE_DISPERSION
			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
			for ( int i = 0; i < 3; i ++ ) {
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
		
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ndcPos.xy / ndcPos.w;
				refractionCoords += 1.0;
				refractionCoords /= 2.0;
		
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );
				transmittedLight[ i ] = transmissionSample[ i ];
				transmittedLight.a += transmissionSample.a;
				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];
			}
			transmittedLight.a /= 3.0;
		
		#else
		
			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );
			vec3 refractedRayExit = position + transmissionRay;
			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
			vec2 refractionCoords = ndcPos.xy / ndcPos.w;
			refractionCoords += 1.0;
			refractionCoords /= 2.0;
			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
		
		#endif
		vec3 attenuatedColor = transmittance * transmittedLight.rgb;
		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );
		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;
		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );
	}
#endif`,jg=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_SPECULARMAP
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Zg=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	uniform mat3 mapTransform;
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	uniform mat3 alphaMapTransform;
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	uniform mat3 lightMapTransform;
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	uniform mat3 aoMapTransform;
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	uniform mat3 bumpMapTransform;
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	uniform mat3 normalMapTransform;
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_DISPLACEMENTMAP
	uniform mat3 displacementMapTransform;
	varying vec2 vDisplacementMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	uniform mat3 emissiveMapTransform;
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	uniform mat3 metalnessMapTransform;
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	uniform mat3 roughnessMapTransform;
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	uniform mat3 anisotropyMapTransform;
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	uniform mat3 clearcoatMapTransform;
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform mat3 clearcoatNormalMapTransform;
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform mat3 clearcoatRoughnessMapTransform;
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	uniform mat3 sheenColorMapTransform;
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	uniform mat3 sheenRoughnessMapTransform;
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	uniform mat3 iridescenceMapTransform;
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform mat3 iridescenceThicknessMapTransform;
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SPECULARMAP
	uniform mat3 specularMapTransform;
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	uniform mat3 specularColorMapTransform;
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	uniform mat3 specularIntensityMapTransform;
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Jg=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	vUv = vec3( uv, 1 ).xy;
#endif
#ifdef USE_MAP
	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ALPHAMAP
	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_LIGHTMAP
	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_AOMAP
	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_BUMPMAP
	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_NORMALMAP
	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DISPLACEMENTMAP
	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_EMISSIVEMAP
	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_METALNESSMAP
	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ANISOTROPYMAP
	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOATMAP
	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCEMAP
	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_COLORMAP
	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULARMAP
	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_COLORMAP
	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_TRANSMISSIONMAP
	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_THICKNESSMAP
	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;
#endif`,Qg=`#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
	vec4 worldPosition = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		worldPosition = batchingMatrix * worldPosition;
	#endif
	#ifdef USE_INSTANCING
		worldPosition = instanceMatrix * worldPosition;
	#endif
	worldPosition = modelMatrix * worldPosition;
#endif`;const e0=`varying vec2 vUv;
uniform mat3 uvTransform;
void main() {
	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`,t0=`uniform sampler2D t2D;
uniform float backgroundIntensity;
varying vec2 vUv;
void main() {
	vec4 texColor = texture2D( t2D, vUv );
	#ifdef DECODE_VIDEO_TEXTURE
		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,n0=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,i0=`#ifdef ENVMAP_TYPE_CUBE
	uniform samplerCube envMap;
#elif defined( ENVMAP_TYPE_CUBE_UV )
	uniform sampler2D envMap;
#endif
uniform float flipEnvMap;
uniform float backgroundBlurriness;
uniform float backgroundIntensity;
uniform mat3 backgroundRotation;
varying vec3 vWorldDirection;
#include <cube_uv_reflection_fragment>
void main() {
	#ifdef ENVMAP_TYPE_CUBE
		vec4 texColor = textureCube( envMap, backgroundRotation * vec3( flipEnvMap * vWorldDirection.x, vWorldDirection.yz ) );
	#elif defined( ENVMAP_TYPE_CUBE_UV )
		vec4 texColor = textureCubeUV( envMap, backgroundRotation * vWorldDirection, backgroundBlurriness );
	#else
		vec4 texColor = vec4( 0.0, 0.0, 0.0, 1.0 );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,s0=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,r0=`uniform samplerCube tCube;
uniform float tFlip;
uniform float opacity;
varying vec3 vWorldDirection;
void main() {
	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );
	gl_FragColor = texColor;
	gl_FragColor.a *= opacity;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,o0=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec2 vHighPrecisionZW;
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vHighPrecisionZW = gl_Position.zw;
}`,a0=`#if DEPTH_PACKING == 3200
	uniform float opacity;
#endif
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
varying vec2 vHighPrecisionZW;
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#if DEPTH_PACKING == 3200
		diffuseColor.a = opacity;
	#endif
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <logdepthbuf_fragment>
	float fragCoordZ = 0.5 * vHighPrecisionZW[0] / vHighPrecisionZW[1] + 0.5;
	#if DEPTH_PACKING == 3200
		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );
	#elif DEPTH_PACKING == 3201
		gl_FragColor = packDepthToRGBA( fragCoordZ );
	#elif DEPTH_PACKING == 3202
		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );
	#elif DEPTH_PACKING == 3203
		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );
	#endif
}`,c0=`#define DISTANCE
varying vec3 vWorldPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <clipping_planes_vertex>
	vWorldPosition = worldPosition.xyz;
}`,l0=`#define DISTANCE
uniform vec3 referencePosition;
uniform float nearDistance;
uniform float farDistance;
varying vec3 vWorldPosition;
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <clipping_planes_pars_fragment>
void main () {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	float dist = length( vWorldPosition - referencePosition );
	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );
	dist = saturate( dist );
	gl_FragColor = packDepthToRGBA( dist );
}`,u0=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
}`,f0=`uniform sampler2D tEquirect;
varying vec3 vWorldDirection;
#include <common>
void main() {
	vec3 direction = normalize( vWorldDirection );
	vec2 sampleUV = equirectUv( direction );
	gl_FragColor = texture2D( tEquirect, sampleUV );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,d0=`uniform float scale;
attribute float lineDistance;
varying float vLineDistance;
#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	vLineDistance = scale * lineDistance;
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,h0=`uniform vec3 diffuse;
uniform float opacity;
uniform float dashSize;
uniform float totalSize;
varying float vLineDistance;
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	if ( mod( vLineDistance, totalSize ) > dashSize ) {
		discard;
	}
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,p0=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinbase_vertex>
		#include <skinnormal_vertex>
		#include <defaultnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <fog_vertex>
}`,m0=`uniform vec3 diffuse;
uniform float opacity;
#ifndef FLAT_SHADED
	varying vec3 vNormal;
#endif
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
	#else
		reflectedLight.indirectDiffuse += vec3( 1.0 );
	#endif
	#include <aomap_fragment>
	reflectedLight.indirectDiffuse *= diffuseColor.rgb;
	vec3 outgoingLight = reflectedLight.indirectDiffuse;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,g0=`#define LAMBERT
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,_0=`#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_lambert_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_lambert_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,v0=`#define MATCAP
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <displacementmap_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
	vViewPosition = - mvPosition.xyz;
}`,x0=`#define MATCAP
uniform vec3 diffuse;
uniform float opacity;
uniform sampler2D matcap;
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	vec3 viewDir = normalize( vViewPosition );
	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );
	vec3 y = cross( viewDir, x );
	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;
	#ifdef USE_MATCAP
		vec4 matcapColor = texture2D( matcap, uv );
	#else
		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );
	#endif
	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,y0=`#define NORMAL
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	vViewPosition = - mvPosition.xyz;
#endif
}`,S0=`#define NORMAL
uniform float opacity;
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <packing>
#include <uv_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	gl_FragColor = vec4( packNormalToRGB( normal ), diffuseColor.a );
	#ifdef OPAQUE
		gl_FragColor.a = 1.0;
	#endif
}`,M0=`#define PHONG
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,E0=`#define PHONG
uniform vec3 diffuse;
uniform vec3 emissive;
uniform vec3 specular;
uniform float shininess;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_phong_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_phong_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,b0=`#define STANDARD
varying vec3 vViewPosition;
#ifdef USE_TRANSMISSION
	varying vec3 vWorldPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
#ifdef USE_TRANSMISSION
	vWorldPosition = worldPosition.xyz;
#endif
}`,T0=`#define STANDARD
#ifdef PHYSICAL
	#define IOR
	#define USE_SPECULAR
#endif
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
#ifdef IOR
	uniform float ior;
#endif
#ifdef USE_SPECULAR
	uniform float specularIntensity;
	uniform vec3 specularColor;
	#ifdef USE_SPECULAR_COLORMAP
		uniform sampler2D specularColorMap;
	#endif
	#ifdef USE_SPECULAR_INTENSITYMAP
		uniform sampler2D specularIntensityMap;
	#endif
#endif
#ifdef USE_CLEARCOAT
	uniform float clearcoat;
	uniform float clearcoatRoughness;
#endif
#ifdef USE_DISPERSION
	uniform float dispersion;
#endif
#ifdef USE_IRIDESCENCE
	uniform float iridescence;
	uniform float iridescenceIOR;
	uniform float iridescenceThicknessMinimum;
	uniform float iridescenceThicknessMaximum;
#endif
#ifdef USE_SHEEN
	uniform vec3 sheenColor;
	uniform float sheenRoughness;
	#ifdef USE_SHEEN_COLORMAP
		uniform sampler2D sheenColorMap;
	#endif
	#ifdef USE_SHEEN_ROUGHNESSMAP
		uniform sampler2D sheenRoughnessMap;
	#endif
#endif
#ifdef USE_ANISOTROPY
	uniform vec2 anisotropyVector;
	#ifdef USE_ANISOTROPYMAP
		uniform sampler2D anisotropyMap;
	#endif
#endif
varying vec3 vViewPosition;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <iridescence_fragment>
#include <cube_uv_reflection_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_physical_pars_fragment>
#include <transmission_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <clearcoat_pars_fragment>
#include <iridescence_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <roughnessmap_fragment>
	#include <metalnessmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <clearcoat_normal_fragment_begin>
	#include <clearcoat_normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_physical_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
	#include <transmission_fragment>
	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
	#ifdef USE_SHEEN
		float sheenEnergyComp = 1.0 - 0.157 * max3( material.sheenColor );
		outgoingLight = outgoingLight * sheenEnergyComp + sheenSpecularDirect + sheenSpecularIndirect;
	#endif
	#ifdef USE_CLEARCOAT
		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );
		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;
	#endif
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,A0=`#define TOON
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,w0=`#define TOON
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <gradientmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_toon_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_toon_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,C0=`uniform float size;
uniform float scale;
#include <common>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_POINTS_UV
	varying vec2 vUv;
	uniform mat3 uvTransform;
#endif
void main() {
	#ifdef USE_POINTS_UV
		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	#endif
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	gl_PointSize = size;
	#ifdef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	#endif
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <fog_vertex>
}`,R0=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <map_particle_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_particle_fragment>
	#include <color_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,I0=`#include <common>
#include <batching_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,P0=`uniform vec3 color;
uniform float opacity;
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	#include <logdepthbuf_fragment>
	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,D0=`uniform float rotation;
uniform vec2 center;
#include <common>
#include <uv_pars_vertex>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	vec4 mvPosition = modelViewMatrix[ 3 ];
	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
	#ifndef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) scale *= - mvPosition.z;
	#endif
	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;
	vec2 rotatedPosition;
	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;
	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;
	mvPosition.xy += rotatedPosition;
	gl_Position = projectionMatrix * mvPosition;
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,L0=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,Ue={alphahash_fragment:tm,alphahash_pars_fragment:nm,alphamap_fragment:im,alphamap_pars_fragment:sm,alphatest_fragment:rm,alphatest_pars_fragment:om,aomap_fragment:am,aomap_pars_fragment:cm,batching_pars_vertex:lm,batching_vertex:um,begin_vertex:fm,beginnormal_vertex:dm,bsdfs:hm,iridescence_fragment:pm,bumpmap_pars_fragment:mm,clipping_planes_fragment:gm,clipping_planes_pars_fragment:_m,clipping_planes_pars_vertex:vm,clipping_planes_vertex:xm,color_fragment:ym,color_pars_fragment:Sm,color_pars_vertex:Mm,color_vertex:Em,common:bm,cube_uv_reflection_fragment:Tm,defaultnormal_vertex:Am,displacementmap_pars_vertex:wm,displacementmap_vertex:Cm,emissivemap_fragment:Rm,emissivemap_pars_fragment:Im,colorspace_fragment:Pm,colorspace_pars_fragment:Dm,envmap_fragment:Lm,envmap_common_pars_fragment:Um,envmap_pars_fragment:Nm,envmap_pars_vertex:Om,envmap_physical_pars_fragment:$m,envmap_vertex:Fm,fog_vertex:Bm,fog_pars_vertex:km,fog_fragment:Hm,fog_pars_fragment:zm,gradientmap_pars_fragment:Gm,lightmap_pars_fragment:Vm,lights_lambert_fragment:Wm,lights_lambert_pars_fragment:Xm,lights_pars_begin:Ym,lights_toon_fragment:qm,lights_toon_pars_fragment:Km,lights_phong_fragment:jm,lights_phong_pars_fragment:Zm,lights_physical_fragment:Jm,lights_physical_pars_fragment:Qm,lights_fragment_begin:eg,lights_fragment_maps:tg,lights_fragment_end:ng,logdepthbuf_fragment:ig,logdepthbuf_pars_fragment:sg,logdepthbuf_pars_vertex:rg,logdepthbuf_vertex:og,map_fragment:ag,map_pars_fragment:cg,map_particle_fragment:lg,map_particle_pars_fragment:ug,metalnessmap_fragment:fg,metalnessmap_pars_fragment:dg,morphinstance_vertex:hg,morphcolor_vertex:pg,morphnormal_vertex:mg,morphtarget_pars_vertex:gg,morphtarget_vertex:_g,normal_fragment_begin:vg,normal_fragment_maps:xg,normal_pars_fragment:yg,normal_pars_vertex:Sg,normal_vertex:Mg,normalmap_pars_fragment:Eg,clearcoat_normal_fragment_begin:bg,clearcoat_normal_fragment_maps:Tg,clearcoat_pars_fragment:Ag,iridescence_pars_fragment:wg,opaque_fragment:Cg,packing:Rg,premultiplied_alpha_fragment:Ig,project_vertex:Pg,dithering_fragment:Dg,dithering_pars_fragment:Lg,roughnessmap_fragment:Ug,roughnessmap_pars_fragment:Ng,shadowmap_pars_fragment:Og,shadowmap_pars_vertex:Fg,shadowmap_vertex:Bg,shadowmask_pars_fragment:kg,skinbase_vertex:Hg,skinning_pars_vertex:zg,skinning_vertex:Gg,skinnormal_vertex:Vg,specularmap_fragment:Wg,specularmap_pars_fragment:Xg,tonemapping_fragment:Yg,tonemapping_pars_fragment:$g,transmission_fragment:qg,transmission_pars_fragment:Kg,uv_pars_fragment:jg,uv_pars_vertex:Zg,uv_vertex:Jg,worldpos_vertex:Qg,background_vert:e0,background_frag:t0,backgroundCube_vert:n0,backgroundCube_frag:i0,cube_vert:s0,cube_frag:r0,depth_vert:o0,depth_frag:a0,distanceRGBA_vert:c0,distanceRGBA_frag:l0,equirect_vert:u0,equirect_frag:f0,linedashed_vert:d0,linedashed_frag:h0,meshbasic_vert:p0,meshbasic_frag:m0,meshlambert_vert:g0,meshlambert_frag:_0,meshmatcap_vert:v0,meshmatcap_frag:x0,meshnormal_vert:y0,meshnormal_frag:S0,meshphong_vert:M0,meshphong_frag:E0,meshphysical_vert:b0,meshphysical_frag:T0,meshtoon_vert:A0,meshtoon_frag:w0,points_vert:C0,points_frag:R0,shadow_vert:I0,shadow_frag:P0,sprite_vert:D0,sprite_frag:L0},re={common:{diffuse:{value:new et(16777215)},opacity:{value:1},map:{value:null},mapTransform:{value:new Ne},alphaMap:{value:null},alphaMapTransform:{value:new Ne},alphaTest:{value:0}},specularmap:{specularMap:{value:null},specularMapTransform:{value:new Ne}},envmap:{envMap:{value:null},envMapRotation:{value:new Ne},flipEnvMap:{value:-1},reflectivity:{value:1},ior:{value:1.5},refractionRatio:{value:.98}},aomap:{aoMap:{value:null},aoMapIntensity:{value:1},aoMapTransform:{value:new Ne}},lightmap:{lightMap:{value:null},lightMapIntensity:{value:1},lightMapTransform:{value:new Ne}},bumpmap:{bumpMap:{value:null},bumpMapTransform:{value:new Ne},bumpScale:{value:1}},normalmap:{normalMap:{value:null},normalMapTransform:{value:new Ne},normalScale:{value:new rt(1,1)}},displacementmap:{displacementMap:{value:null},displacementMapTransform:{value:new Ne},displacementScale:{value:1},displacementBias:{value:0}},emissivemap:{emissiveMap:{value:null},emissiveMapTransform:{value:new Ne}},metalnessmap:{metalnessMap:{value:null},metalnessMapTransform:{value:new Ne}},roughnessmap:{roughnessMap:{value:null},roughnessMapTransform:{value:new Ne}},gradientmap:{gradientMap:{value:null}},fog:{fogDensity:{value:25e-5},fogNear:{value:1},fogFar:{value:2e3},fogColor:{value:new et(16777215)}},lights:{ambientLightColor:{value:[]},lightProbe:{value:[]},directionalLights:{value:[],properties:{direction:{},color:{}}},directionalLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},directionalShadowMap:{value:[]},directionalShadowMatrix:{value:[]},spotLights:{value:[],properties:{color:{},position:{},direction:{},distance:{},coneCos:{},penumbraCos:{},decay:{}}},spotLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},spotLightMap:{value:[]},spotShadowMap:{value:[]},spotLightMatrix:{value:[]},pointLights:{value:[],properties:{color:{},position:{},decay:{},distance:{}}},pointLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{},shadowCameraNear:{},shadowCameraFar:{}}},pointShadowMap:{value:[]},pointShadowMatrix:{value:[]},hemisphereLights:{value:[],properties:{direction:{},skyColor:{},groundColor:{}}},rectAreaLights:{value:[],properties:{color:{},position:{},width:{},height:{}}},ltc_1:{value:null},ltc_2:{value:null}},points:{diffuse:{value:new et(16777215)},opacity:{value:1},size:{value:1},scale:{value:1},map:{value:null},alphaMap:{value:null},alphaMapTransform:{value:new Ne},alphaTest:{value:0},uvTransform:{value:new Ne}},sprite:{diffuse:{value:new et(16777215)},opacity:{value:1},center:{value:new rt(.5,.5)},rotation:{value:0},map:{value:null},mapTransform:{value:new Ne},alphaMap:{value:null},alphaMapTransform:{value:new Ne},alphaTest:{value:0}}},fn={basic:{uniforms:Rt([re.common,re.specularmap,re.envmap,re.aomap,re.lightmap,re.fog]),vertexShader:Ue.meshbasic_vert,fragmentShader:Ue.meshbasic_frag},lambert:{uniforms:Rt([re.common,re.specularmap,re.envmap,re.aomap,re.lightmap,re.emissivemap,re.bumpmap,re.normalmap,re.displacementmap,re.fog,re.lights,{emissive:{value:new et(0)}}]),vertexShader:Ue.meshlambert_vert,fragmentShader:Ue.meshlambert_frag},phong:{uniforms:Rt([re.common,re.specularmap,re.envmap,re.aomap,re.lightmap,re.emissivemap,re.bumpmap,re.normalmap,re.displacementmap,re.fog,re.lights,{emissive:{value:new et(0)},specular:{value:new et(1118481)},shininess:{value:30}}]),vertexShader:Ue.meshphong_vert,fragmentShader:Ue.meshphong_frag},standard:{uniforms:Rt([re.common,re.envmap,re.aomap,re.lightmap,re.emissivemap,re.bumpmap,re.normalmap,re.displacementmap,re.roughnessmap,re.metalnessmap,re.fog,re.lights,{emissive:{value:new et(0)},roughness:{value:1},metalness:{value:0},envMapIntensity:{value:1}}]),vertexShader:Ue.meshphysical_vert,fragmentShader:Ue.meshphysical_frag},toon:{uniforms:Rt([re.common,re.aomap,re.lightmap,re.emissivemap,re.bumpmap,re.normalmap,re.displacementmap,re.gradientmap,re.fog,re.lights,{emissive:{value:new et(0)}}]),vertexShader:Ue.meshtoon_vert,fragmentShader:Ue.meshtoon_frag},matcap:{uniforms:Rt([re.common,re.bumpmap,re.normalmap,re.displacementmap,re.fog,{matcap:{value:null}}]),vertexShader:Ue.meshmatcap_vert,fragmentShader:Ue.meshmatcap_frag},points:{uniforms:Rt([re.points,re.fog]),vertexShader:Ue.points_vert,fragmentShader:Ue.points_frag},dashed:{uniforms:Rt([re.common,re.fog,{scale:{value:1},dashSize:{value:1},totalSize:{value:2}}]),vertexShader:Ue.linedashed_vert,fragmentShader:Ue.linedashed_frag},depth:{uniforms:Rt([re.common,re.displacementmap]),vertexShader:Ue.depth_vert,fragmentShader:Ue.depth_frag},normal:{uniforms:Rt([re.common,re.bumpmap,re.normalmap,re.displacementmap,{opacity:{value:1}}]),vertexShader:Ue.meshnormal_vert,fragmentShader:Ue.meshnormal_frag},sprite:{uniforms:Rt([re.sprite,re.fog]),vertexShader:Ue.sprite_vert,fragmentShader:Ue.sprite_frag},background:{uniforms:{uvTransform:{value:new Ne},t2D:{value:null},backgroundIntensity:{value:1}},vertexShader:Ue.background_vert,fragmentShader:Ue.background_frag},backgroundCube:{uniforms:{envMap:{value:null},flipEnvMap:{value:-1},backgroundBlurriness:{value:0},backgroundIntensity:{value:1},backgroundRotation:{value:new Ne}},vertexShader:Ue.backgroundCube_vert,fragmentShader:Ue.backgroundCube_frag},cube:{uniforms:{tCube:{value:null},tFlip:{value:-1},opacity:{value:1}},vertexShader:Ue.cube_vert,fragmentShader:Ue.cube_frag},equirect:{uniforms:{tEquirect:{value:null}},vertexShader:Ue.equirect_vert,fragmentShader:Ue.equirect_frag},distanceRGBA:{uniforms:Rt([re.common,re.displacementmap,{referencePosition:{value:new z},nearDistance:{value:1},farDistance:{value:1e3}}]),vertexShader:Ue.distanceRGBA_vert,fragmentShader:Ue.distanceRGBA_frag},shadow:{uniforms:Rt([re.lights,re.fog,{color:{value:new et(0)},opacity:{value:1}}]),vertexShader:Ue.shadow_vert,fragmentShader:Ue.shadow_frag}};fn.physical={uniforms:Rt([fn.standard.uniforms,{clearcoat:{value:0},clearcoatMap:{value:null},clearcoatMapTransform:{value:new Ne},clearcoatNormalMap:{value:null},clearcoatNormalMapTransform:{value:new Ne},clearcoatNormalScale:{value:new rt(1,1)},clearcoatRoughness:{value:0},clearcoatRoughnessMap:{value:null},clearcoatRoughnessMapTransform:{value:new Ne},dispersion:{value:0},iridescence:{value:0},iridescenceMap:{value:null},iridescenceMapTransform:{value:new Ne},iridescenceIOR:{value:1.3},iridescenceThicknessMinimum:{value:100},iridescenceThicknessMaximum:{value:400},iridescenceThicknessMap:{value:null},iridescenceThicknessMapTransform:{value:new Ne},sheen:{value:0},sheenColor:{value:new et(0)},sheenColorMap:{value:null},sheenColorMapTransform:{value:new Ne},sheenRoughness:{value:1},sheenRoughnessMap:{value:null},sheenRoughnessMapTransform:{value:new Ne},transmission:{value:0},transmissionMap:{value:null},transmissionMapTransform:{value:new Ne},transmissionSamplerSize:{value:new rt},transmissionSamplerMap:{value:null},thickness:{value:0},thicknessMap:{value:null},thicknessMapTransform:{value:new Ne},attenuationDistance:{value:0},attenuationColor:{value:new et(0)},specularColor:{value:new et(1,1,1)},specularColorMap:{value:null},specularColorMapTransform:{value:new Ne},specularIntensity:{value:1},specularIntensityMap:{value:null},specularIntensityMapTransform:{value:new Ne},anisotropyVector:{value:new rt},anisotropyMap:{value:null},anisotropyMapTransform:{value:new Ne}}]),vertexShader:Ue.meshphysical_vert,fragmentShader:Ue.meshphysical_frag};const lr={r:0,b:0,g:0},ai=new Dn,U0=new pt;function N0(n,e,t,i,s,r,o){const a=new et(0);let c=r===!0?0:1,l,u,f=null,d=0,m=null;function g(y){let x=y.isScene===!0?y.background:null;return x&&x.isTexture&&(x=(y.backgroundBlurriness>0?t:e).get(x)),x}function _(y){let x=!1;const b=g(y);b===null?p(a,c):b&&b.isColor&&(p(b,1),x=!0);const C=n.xr.getEnvironmentBlendMode();C==="additive"?i.buffers.color.setClear(0,0,0,1,o):C==="alpha-blend"&&i.buffers.color.setClear(0,0,0,0,o),(n.autoClear||x)&&(i.buffers.depth.setTest(!0),i.buffers.depth.setMask(!0),i.buffers.color.setMask(!0),n.clear(n.autoClearColor,n.autoClearDepth,n.autoClearStencil))}function h(y,x){const b=g(x);b&&(b.isCubeTexture||b.mapping===co)?(u===void 0&&(u=new xt(new Os(1,1,1),new jn({name:"BackgroundCubeMaterial",uniforms:ji(fn.backgroundCube.uniforms),vertexShader:fn.backgroundCube.vertexShader,fragmentShader:fn.backgroundCube.fragmentShader,side:Bt,depthTest:!1,depthWrite:!1,fog:!1})),u.geometry.deleteAttribute("normal"),u.geometry.deleteAttribute("uv"),u.onBeforeRender=function(C,w,T){this.matrixWorld.copyPosition(T.matrixWorld)},Object.defineProperty(u.material,"envMap",{get:function(){return this.uniforms.envMap.value}}),s.update(u)),ai.copy(x.backgroundRotation),ai.x*=-1,ai.y*=-1,ai.z*=-1,b.isCubeTexture&&b.isRenderTargetTexture===!1&&(ai.y*=-1,ai.z*=-1),u.material.uniforms.envMap.value=b,u.material.uniforms.flipEnvMap.value=b.isCubeTexture&&b.isRenderTargetTexture===!1?-1:1,u.material.uniforms.backgroundBlurriness.value=x.backgroundBlurriness,u.material.uniforms.backgroundIntensity.value=x.backgroundIntensity,u.material.uniforms.backgroundRotation.value.setFromMatrix4(U0.makeRotationFromEuler(ai)),u.material.toneMapped=Qe.getTransfer(b.colorSpace)!==lt,(f!==b||d!==b.version||m!==n.toneMapping)&&(u.material.needsUpdate=!0,f=b,d=b.version,m=n.toneMapping),u.layers.enableAll(),y.unshift(u,u.geometry,u.material,0,0,null)):b&&b.isTexture&&(l===void 0&&(l=new xt(new Fs(2,2),new jn({name:"BackgroundMaterial",uniforms:ji(fn.background.uniforms),vertexShader:fn.background.vertexShader,fragmentShader:fn.background.fragmentShader,side:Kn,depthTest:!1,depthWrite:!1,fog:!1})),l.geometry.deleteAttribute("normal"),Object.defineProperty(l.material,"map",{get:function(){return this.uniforms.t2D.value}}),s.update(l)),l.material.uniforms.t2D.value=b,l.material.uniforms.backgroundIntensity.value=x.backgroundIntensity,l.material.toneMapped=Qe.getTransfer(b.colorSpace)!==lt,b.matrixAutoUpdate===!0&&b.updateMatrix(),l.material.uniforms.uvTransform.value.copy(b.matrix),(f!==b||d!==b.version||m!==n.toneMapping)&&(l.material.needsUpdate=!0,f=b,d=b.version,m=n.toneMapping),l.layers.enableAll(),y.unshift(l,l.geometry,l.material,0,0,null))}function p(y,x){y.getRGB(lr,Yf(n)),i.buffers.color.setClear(lr.r,lr.g,lr.b,x,o)}return{getClearColor:function(){return a},setClearColor:function(y,x=1){a.set(y),c=x,p(a,c)},getClearAlpha:function(){return c},setClearAlpha:function(y){c=y,p(a,c)},render:_,addToRenderList:h}}function O0(n,e){const t=n.getParameter(n.MAX_VERTEX_ATTRIBS),i={},s=d(null);let r=s,o=!1;function a(v,M,G,P,O){let B=!1;const F=f(P,G,M);r!==F&&(r=F,l(r.object)),B=m(v,P,G,O),B&&g(v,P,G,O),O!==null&&e.update(O,n.ELEMENT_ARRAY_BUFFER),(B||o)&&(o=!1,b(v,M,G,P),O!==null&&n.bindBuffer(n.ELEMENT_ARRAY_BUFFER,e.get(O).buffer))}function c(){return n.createVertexArray()}function l(v){return n.bindVertexArray(v)}function u(v){return n.deleteVertexArray(v)}function f(v,M,G){const P=G.wireframe===!0;let O=i[v.id];O===void 0&&(O={},i[v.id]=O);let B=O[M.id];B===void 0&&(B={},O[M.id]=B);let F=B[P];return F===void 0&&(F=d(c()),B[P]=F),F}function d(v){const M=[],G=[],P=[];for(let O=0;O<t;O++)M[O]=0,G[O]=0,P[O]=0;return{geometry:null,program:null,wireframe:!1,newAttributes:M,enabledAttributes:G,attributeDivisors:P,object:v,attributes:{},index:null}}function m(v,M,G,P){const O=r.attributes,B=M.attributes;let F=0;const W=G.getAttributes();for(const N in W)if(W[N].location>=0){const se=O[N];let ne=B[N];if(ne===void 0&&(N==="instanceMatrix"&&v.instanceMatrix&&(ne=v.instanceMatrix),N==="instanceColor"&&v.instanceColor&&(ne=v.instanceColor)),se===void 0||se.attribute!==ne||ne&&se.data!==ne.data)return!0;F++}return r.attributesNum!==F||r.index!==P}function g(v,M,G,P){const O={},B=M.attributes;let F=0;const W=G.getAttributes();for(const N in W)if(W[N].location>=0){let se=B[N];se===void 0&&(N==="instanceMatrix"&&v.instanceMatrix&&(se=v.instanceMatrix),N==="instanceColor"&&v.instanceColor&&(se=v.instanceColor));const ne={};ne.attribute=se,se&&se.data&&(ne.data=se.data),O[N]=ne,F++}r.attributes=O,r.attributesNum=F,r.index=P}function _(){const v=r.newAttributes;for(let M=0,G=v.length;M<G;M++)v[M]=0}function h(v){p(v,0)}function p(v,M){const G=r.newAttributes,P=r.enabledAttributes,O=r.attributeDivisors;G[v]=1,P[v]===0&&(n.enableVertexAttribArray(v),P[v]=1),O[v]!==M&&(n.vertexAttribDivisor(v,M),O[v]=M)}function y(){const v=r.newAttributes,M=r.enabledAttributes;for(let G=0,P=M.length;G<P;G++)M[G]!==v[G]&&(n.disableVertexAttribArray(G),M[G]=0)}function x(v,M,G,P,O,B,F){F===!0?n.vertexAttribIPointer(v,M,G,O,B):n.vertexAttribPointer(v,M,G,P,O,B)}function b(v,M,G,P){_();const O=P.attributes,B=G.getAttributes(),F=M.defaultAttributeValues;for(const W in B){const N=B[W];if(N.location>=0){let J=O[W];if(J===void 0&&(W==="instanceMatrix"&&v.instanceMatrix&&(J=v.instanceMatrix),W==="instanceColor"&&v.instanceColor&&(J=v.instanceColor)),J!==void 0){const se=J.normalized,ne=J.itemSize,ye=e.get(J);if(ye===void 0)continue;const Le=ye.buffer,Y=ye.type,Q=ye.bytesPerElement,_e=Y===n.INT||Y===n.UNSIGNED_INT||J.gpuType===Ec;if(J.isInterleavedBufferAttribute){const de=J.data,Ie=de.stride,be=J.offset;if(de.isInstancedInterleavedBuffer){for(let ke=0;ke<N.locationSize;ke++)p(N.location+ke,de.meshPerAttribute);v.isInstancedMesh!==!0&&P._maxInstanceCount===void 0&&(P._maxInstanceCount=de.meshPerAttribute*de.count)}else for(let ke=0;ke<N.locationSize;ke++)h(N.location+ke);n.bindBuffer(n.ARRAY_BUFFER,Le);for(let ke=0;ke<N.locationSize;ke++)x(N.location+ke,ne/N.locationSize,Y,se,Ie*Q,(be+ne/N.locationSize*ke)*Q,_e)}else{if(J.isInstancedBufferAttribute){for(let de=0;de<N.locationSize;de++)p(N.location+de,J.meshPerAttribute);v.isInstancedMesh!==!0&&P._maxInstanceCount===void 0&&(P._maxInstanceCount=J.meshPerAttribute*J.count)}else for(let de=0;de<N.locationSize;de++)h(N.location+de);n.bindBuffer(n.ARRAY_BUFFER,Le);for(let de=0;de<N.locationSize;de++)x(N.location+de,ne/N.locationSize,Y,se,ne*Q,ne/N.locationSize*de*Q,_e)}}else if(F!==void 0){const se=F[W];if(se!==void 0)switch(se.length){case 2:n.vertexAttrib2fv(N.location,se);break;case 3:n.vertexAttrib3fv(N.location,se);break;case 4:n.vertexAttrib4fv(N.location,se);break;default:n.vertexAttrib1fv(N.location,se)}}}}y()}function C(){R();for(const v in i){const M=i[v];for(const G in M){const P=M[G];for(const O in P)u(P[O].object),delete P[O];delete M[G]}delete i[v]}}function w(v){if(i[v.id]===void 0)return;const M=i[v.id];for(const G in M){const P=M[G];for(const O in P)u(P[O].object),delete P[O];delete M[G]}delete i[v.id]}function T(v){for(const M in i){const G=i[M];if(G[v.id]===void 0)continue;const P=G[v.id];for(const O in P)u(P[O].object),delete P[O];delete G[v.id]}}function R(){$(),o=!0,r!==s&&(r=s,l(r.object))}function $(){s.geometry=null,s.program=null,s.wireframe=!1}return{setup:a,reset:R,resetDefaultState:$,dispose:C,releaseStatesOfGeometry:w,releaseStatesOfProgram:T,initAttributes:_,enableAttribute:h,disableUnusedAttributes:y}}function F0(n,e,t){let i;function s(l){i=l}function r(l,u){n.drawArrays(i,l,u),t.update(u,i,1)}function o(l,u,f){f!==0&&(n.drawArraysInstanced(i,l,u,f),t.update(u,i,f))}function a(l,u,f){if(f===0)return;e.get("WEBGL_multi_draw").multiDrawArraysWEBGL(i,l,0,u,0,f);let m=0;for(let g=0;g<f;g++)m+=u[g];t.update(m,i,1)}function c(l,u,f,d){if(f===0)return;const m=e.get("WEBGL_multi_draw");if(m===null)for(let g=0;g<l.length;g++)o(l[g],u[g],d[g]);else{m.multiDrawArraysInstancedWEBGL(i,l,0,u,0,d,0,f);let g=0;for(let _=0;_<f;_++)g+=u[_];for(let _=0;_<d.length;_++)t.update(g,i,d[_])}}this.setMode=s,this.render=r,this.renderInstances=o,this.renderMultiDraw=a,this.renderMultiDrawInstances=c}function B0(n,e,t,i){let s;function r(){if(s!==void 0)return s;if(e.has("EXT_texture_filter_anisotropic")===!0){const T=e.get("EXT_texture_filter_anisotropic");s=n.getParameter(T.MAX_TEXTURE_MAX_ANISOTROPY_EXT)}else s=0;return s}function o(T){return!(T!==Ft&&i.convert(T)!==n.getParameter(n.IMPLEMENTATION_COLOR_READ_FORMAT))}function a(T){const R=T===Ps&&(e.has("EXT_color_buffer_half_float")||e.has("EXT_color_buffer_float"));return!(T!==Pn&&i.convert(T)!==n.getParameter(n.IMPLEMENTATION_COLOR_READ_TYPE)&&T!==Cn&&!R)}function c(T){if(T==="highp"){if(n.getShaderPrecisionFormat(n.VERTEX_SHADER,n.HIGH_FLOAT).precision>0&&n.getShaderPrecisionFormat(n.FRAGMENT_SHADER,n.HIGH_FLOAT).precision>0)return"highp";T="mediump"}return T==="mediump"&&n.getShaderPrecisionFormat(n.VERTEX_SHADER,n.MEDIUM_FLOAT).precision>0&&n.getShaderPrecisionFormat(n.FRAGMENT_SHADER,n.MEDIUM_FLOAT).precision>0?"mediump":"lowp"}let l=t.precision!==void 0?t.precision:"highp";const u=c(l);u!==l&&(console.warn("THREE.WebGLRenderer:",l,"not supported, using",u,"instead."),l=u);const f=t.logarithmicDepthBuffer===!0,d=t.reverseDepthBuffer===!0&&e.has("EXT_clip_control");if(d===!0){const T=e.get("EXT_clip_control");T.clipControlEXT(T.LOWER_LEFT_EXT,T.ZERO_TO_ONE_EXT)}const m=n.getParameter(n.MAX_TEXTURE_IMAGE_UNITS),g=n.getParameter(n.MAX_VERTEX_TEXTURE_IMAGE_UNITS),_=n.getParameter(n.MAX_TEXTURE_SIZE),h=n.getParameter(n.MAX_CUBE_MAP_TEXTURE_SIZE),p=n.getParameter(n.MAX_VERTEX_ATTRIBS),y=n.getParameter(n.MAX_VERTEX_UNIFORM_VECTORS),x=n.getParameter(n.MAX_VARYING_VECTORS),b=n.getParameter(n.MAX_FRAGMENT_UNIFORM_VECTORS),C=g>0,w=n.getParameter(n.MAX_SAMPLES);return{isWebGL2:!0,getMaxAnisotropy:r,getMaxPrecision:c,textureFormatReadable:o,textureTypeReadable:a,precision:l,logarithmicDepthBuffer:f,reverseDepthBuffer:d,maxTextures:m,maxVertexTextures:g,maxTextureSize:_,maxCubemapSize:h,maxAttributes:p,maxVertexUniforms:y,maxVaryings:x,maxFragmentUniforms:b,vertexTextures:C,maxSamples:w}}function k0(n){const e=this;let t=null,i=0,s=!1,r=!1;const o=new li,a=new Ne,c={value:null,needsUpdate:!1};this.uniform=c,this.numPlanes=0,this.numIntersection=0,this.init=function(f,d){const m=f.length!==0||d||i!==0||s;return s=d,i=f.length,m},this.beginShadows=function(){r=!0,u(null)},this.endShadows=function(){r=!1},this.setGlobalState=function(f,d){t=u(f,d,0)},this.setState=function(f,d,m){const g=f.clippingPlanes,_=f.clipIntersection,h=f.clipShadows,p=n.get(f);if(!s||g===null||g.length===0||r&&!h)r?u(null):l();else{const y=r?0:i,x=y*4;let b=p.clippingState||null;c.value=b,b=u(g,d,x,m);for(let C=0;C!==x;++C)b[C]=t[C];p.clippingState=b,this.numIntersection=_?this.numPlanes:0,this.numPlanes+=y}};function l(){c.value!==t&&(c.value=t,c.needsUpdate=i>0),e.numPlanes=i,e.numIntersection=0}function u(f,d,m,g){const _=f!==null?f.length:0;let h=null;if(_!==0){if(h=c.value,g!==!0||h===null){const p=m+_*4,y=d.matrixWorldInverse;a.getNormalMatrix(y),(h===null||h.length<p)&&(h=new Float32Array(p));for(let x=0,b=m;x!==_;++x,b+=4)o.copy(f[x]).applyMatrix4(y,a),o.normal.toArray(h,b),h[b+3]=o.constant}c.value=h,c.needsUpdate=!0}return e.numPlanes=_,e.numIntersection=0,h}}function H0(n){let e=new WeakMap;function t(o,a){return a===Ua?o.mapping=Yi:a===Na&&(o.mapping=$i),o}function i(o){if(o&&o.isTexture){const a=o.mapping;if(a===Ua||a===Na)if(e.has(o)){const c=e.get(o).texture;return t(c,o.mapping)}else{const c=o.image;if(c&&c.height>0){const l=new Zp(c.height);return l.fromEquirectangularTexture(n,o),e.set(o,l),o.addEventListener("dispose",s),t(l.texture,o.mapping)}else return null}}return o}function s(o){const a=o.target;a.removeEventListener("dispose",s);const c=e.get(a);c!==void 0&&(e.delete(a),c.dispose())}function r(){e=new WeakMap}return{get:i,dispose:r}}class Zf extends $f{constructor(e=-1,t=1,i=1,s=-1,r=.1,o=2e3){super(),this.isOrthographicCamera=!0,this.type="OrthographicCamera",this.zoom=1,this.view=null,this.left=e,this.right=t,this.top=i,this.bottom=s,this.near=r,this.far=o,this.updateProjectionMatrix()}copy(e,t){return super.copy(e,t),this.left=e.left,this.right=e.right,this.top=e.top,this.bottom=e.bottom,this.near=e.near,this.far=e.far,this.zoom=e.zoom,this.view=e.view===null?null:Object.assign({},e.view),this}setViewOffset(e,t,i,s,r,o){this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=e,this.view.fullHeight=t,this.view.offsetX=i,this.view.offsetY=s,this.view.width=r,this.view.height=o,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){const e=(this.right-this.left)/(2*this.zoom),t=(this.top-this.bottom)/(2*this.zoom),i=(this.right+this.left)/2,s=(this.top+this.bottom)/2;let r=i-e,o=i+e,a=s+t,c=s-t;if(this.view!==null&&this.view.enabled){const l=(this.right-this.left)/this.view.fullWidth/this.zoom,u=(this.top-this.bottom)/this.view.fullHeight/this.zoom;r+=l*this.view.offsetX,o=r+l*this.view.width,a-=u*this.view.offsetY,c=a-u*this.view.height}this.projectionMatrix.makeOrthographic(r,o,a,c,this.near,this.far,this.coordinateSystem),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(e){const t=super.toJSON(e);return t.object.zoom=this.zoom,t.object.left=this.left,t.object.right=this.right,t.object.top=this.top,t.object.bottom=this.bottom,t.object.near=this.near,t.object.far=this.far,this.view!==null&&(t.object.view=Object.assign({},this.view)),t}}const Bi=4,Il=[.125,.215,.35,.446,.526,.582],di=20,ia=new Zf,Pl=new et;let sa=null,ra=0,oa=0,aa=!1;const ui=(1+Math.sqrt(5))/2,Ni=1/ui,Dl=[new z(-ui,Ni,0),new z(ui,Ni,0),new z(-Ni,0,ui),new z(Ni,0,ui),new z(0,ui,-Ni),new z(0,ui,Ni),new z(-1,1,-1),new z(1,1,-1),new z(-1,1,1),new z(1,1,1)];class Ll{constructor(e){this._renderer=e,this._pingPongRenderTarget=null,this._lodMax=0,this._cubeSize=0,this._lodPlanes=[],this._sizeLods=[],this._sigmas=[],this._blurMaterial=null,this._cubemapMaterial=null,this._equirectMaterial=null,this._compileMaterial(this._blurMaterial)}fromScene(e,t=0,i=.1,s=100){sa=this._renderer.getRenderTarget(),ra=this._renderer.getActiveCubeFace(),oa=this._renderer.getActiveMipmapLevel(),aa=this._renderer.xr.enabled,this._renderer.xr.enabled=!1,this._setSize(256);const r=this._allocateTargets();return r.depthBuffer=!0,this._sceneToCubeUV(e,i,s,r),t>0&&this._blur(r,0,0,t),this._applyPMREM(r),this._cleanup(r),r}fromEquirectangular(e,t=null){return this._fromTexture(e,t)}fromCubemap(e,t=null){return this._fromTexture(e,t)}compileCubemapShader(){this._cubemapMaterial===null&&(this._cubemapMaterial=Ol(),this._compileMaterial(this._cubemapMaterial))}compileEquirectangularShader(){this._equirectMaterial===null&&(this._equirectMaterial=Nl(),this._compileMaterial(this._equirectMaterial))}dispose(){this._dispose(),this._cubemapMaterial!==null&&this._cubemapMaterial.dispose(),this._equirectMaterial!==null&&this._equirectMaterial.dispose()}_setSize(e){this._lodMax=Math.floor(Math.log2(e)),this._cubeSize=Math.pow(2,this._lodMax)}_dispose(){this._blurMaterial!==null&&this._blurMaterial.dispose(),this._pingPongRenderTarget!==null&&this._pingPongRenderTarget.dispose();for(let e=0;e<this._lodPlanes.length;e++)this._lodPlanes[e].dispose()}_cleanup(e){this._renderer.setRenderTarget(sa,ra,oa),this._renderer.xr.enabled=aa,e.scissorTest=!1,ur(e,0,0,e.width,e.height)}_fromTexture(e,t){e.mapping===Yi||e.mapping===$i?this._setSize(e.image.length===0?16:e.image[0].width||e.image[0].image.width):this._setSize(e.image.width/4),sa=this._renderer.getRenderTarget(),ra=this._renderer.getActiveCubeFace(),oa=this._renderer.getActiveMipmapLevel(),aa=this._renderer.xr.enabled,this._renderer.xr.enabled=!1;const i=t||this._allocateTargets();return this._textureToCubeUV(e,i),this._applyPMREM(i),this._cleanup(i),i}_allocateTargets(){const e=3*Math.max(this._cubeSize,112),t=4*this._cubeSize,i={magFilter:Yt,minFilter:Yt,generateMipmaps:!1,type:Ps,format:Ft,colorSpace:Qn,depthBuffer:!1},s=Ul(e,t,i);if(this._pingPongRenderTarget===null||this._pingPongRenderTarget.width!==e||this._pingPongRenderTarget.height!==t){this._pingPongRenderTarget!==null&&this._dispose(),this._pingPongRenderTarget=Ul(e,t,i);const{_lodMax:r}=this;({sizeLods:this._sizeLods,lodPlanes:this._lodPlanes,sigmas:this._sigmas}=z0(r)),this._blurMaterial=G0(r,e,t)}return s}_compileMaterial(e){const t=new xt(this._lodPlanes[0],e);this._renderer.compile(t,ia)}_sceneToCubeUV(e,t,i,s){const a=new rn(90,1,t,i),c=[1,-1,1,1,1,1],l=[1,1,1,-1,-1,-1],u=this._renderer,f=u.autoClear,d=u.toneMapping;u.getClearColor(Pl),u.toneMapping=Yn,u.autoClear=!1;const m=new Jt({name:"PMREM.Background",side:Bt,depthWrite:!1,depthTest:!1}),g=new xt(new Os,m);let _=!1;const h=e.background;h?h.isColor&&(m.color.copy(h),e.background=null,_=!0):(m.color.copy(Pl),_=!0);for(let p=0;p<6;p++){const y=p%3;y===0?(a.up.set(0,c[p],0),a.lookAt(l[p],0,0)):y===1?(a.up.set(0,0,c[p]),a.lookAt(0,l[p],0)):(a.up.set(0,c[p],0),a.lookAt(0,0,l[p]));const x=this._cubeSize;ur(s,y*x,p>2?x:0,x,x),u.setRenderTarget(s),_&&u.render(g,a),u.render(e,a)}g.geometry.dispose(),g.material.dispose(),u.toneMapping=d,u.autoClear=f,e.background=h}_textureToCubeUV(e,t){const i=this._renderer,s=e.mapping===Yi||e.mapping===$i;s?(this._cubemapMaterial===null&&(this._cubemapMaterial=Ol()),this._cubemapMaterial.uniforms.flipEnvMap.value=e.isRenderTargetTexture===!1?-1:1):this._equirectMaterial===null&&(this._equirectMaterial=Nl());const r=s?this._cubemapMaterial:this._equirectMaterial,o=new xt(this._lodPlanes[0],r),a=r.uniforms;a.envMap.value=e;const c=this._cubeSize;ur(t,0,0,3*c,2*c),i.setRenderTarget(t),i.render(o,ia)}_applyPMREM(e){const t=this._renderer,i=t.autoClear;t.autoClear=!1;const s=this._lodPlanes.length;for(let r=1;r<s;r++){const o=Math.sqrt(this._sigmas[r]*this._sigmas[r]-this._sigmas[r-1]*this._sigmas[r-1]),a=Dl[(s-r-1)%Dl.length];this._blur(e,r-1,r,o,a)}t.autoClear=i}_blur(e,t,i,s,r){const o=this._pingPongRenderTarget;this._halfBlur(e,o,t,i,s,"latitudinal",r),this._halfBlur(o,e,i,i,s,"longitudinal",r)}_halfBlur(e,t,i,s,r,o,a){const c=this._renderer,l=this._blurMaterial;o!=="latitudinal"&&o!=="longitudinal"&&console.error("blur direction must be either latitudinal or longitudinal!");const u=3,f=new xt(this._lodPlanes[s],l),d=l.uniforms,m=this._sizeLods[i]-1,g=isFinite(r)?Math.PI/(2*m):2*Math.PI/(2*di-1),_=r/g,h=isFinite(r)?1+Math.floor(u*_):di;h>di&&console.warn(`sigmaRadians, ${r}, is too large and will clip, as it requested ${h} samples when the maximum is set to ${di}`);const p=[];let y=0;for(let T=0;T<di;++T){const R=T/_,$=Math.exp(-R*R/2);p.push($),T===0?y+=$:T<h&&(y+=2*$)}for(let T=0;T<p.length;T++)p[T]=p[T]/y;d.envMap.value=e.texture,d.samples.value=h,d.weights.value=p,d.latitudinal.value=o==="latitudinal",a&&(d.poleAxis.value=a);const{_lodMax:x}=this;d.dTheta.value=g,d.mipInt.value=x-i;const b=this._sizeLods[s],C=3*b*(s>x-Bi?s-x+Bi:0),w=4*(this._cubeSize-b);ur(t,C,w,3*b,2*b),c.setRenderTarget(t),c.render(f,ia)}}function z0(n){const e=[],t=[],i=[];let s=n;const r=n-Bi+1+Il.length;for(let o=0;o<r;o++){const a=Math.pow(2,s);t.push(a);let c=1/a;o>n-Bi?c=Il[o-n+Bi-1]:o===0&&(c=0),i.push(c);const l=1/(a-2),u=-l,f=1+l,d=[u,u,f,u,f,f,u,u,f,f,u,f],m=6,g=6,_=3,h=2,p=1,y=new Float32Array(_*g*m),x=new Float32Array(h*g*m),b=new Float32Array(p*g*m);for(let w=0;w<m;w++){const T=w%3*2/3-1,R=w>2?0:-1,$=[T,R,0,T+2/3,R,0,T+2/3,R+1,0,T,R,0,T+2/3,R+1,0,T,R+1,0];y.set($,_*g*w),x.set(d,h*g*w);const v=[w,w,w,w,w,w];b.set(v,p*g*w)}const C=new Dt;C.setAttribute("position",new dn(y,_)),C.setAttribute("uv",new dn(x,h)),C.setAttribute("faceIndex",new dn(b,p)),e.push(C),s>Bi&&s--}return{lodPlanes:e,sizeLods:t,sigmas:i}}function Ul(n,e,t){const i=new _i(n,e,t);return i.texture.mapping=co,i.texture.name="PMREM.cubeUv",i.scissorTest=!0,i}function ur(n,e,t,i,s){n.viewport.set(e,t,i,s),n.scissor.set(e,t,i,s)}function G0(n,e,t){const i=new Float32Array(di),s=new z(0,1,0);return new jn({name:"SphericalGaussianBlur",defines:{n:di,CUBEUV_TEXEL_WIDTH:1/e,CUBEUV_TEXEL_HEIGHT:1/t,CUBEUV_MAX_MIP:`${n}.0`},uniforms:{envMap:{value:null},samples:{value:1},weights:{value:i},latitudinal:{value:!1},dTheta:{value:0},mipInt:{value:0},poleAxis:{value:s}},vertexShader:Ic(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;
			uniform int samples;
			uniform float weights[ n ];
			uniform bool latitudinal;
			uniform float dTheta;
			uniform float mipInt;
			uniform vec3 poleAxis;

			#define ENVMAP_TYPE_CUBE_UV
			#include <cube_uv_reflection_fragment>

			vec3 getSample( float theta, vec3 axis ) {

				float cosTheta = cos( theta );
				// Rodrigues' axis-angle rotation
				vec3 sampleDirection = vOutputDirection * cosTheta
					+ cross( axis, vOutputDirection ) * sin( theta )
					+ axis * dot( axis, vOutputDirection ) * ( 1.0 - cosTheta );

				return bilinearCubeUV( envMap, sampleDirection, mipInt );

			}

			void main() {

				vec3 axis = latitudinal ? poleAxis : cross( poleAxis, vOutputDirection );

				if ( all( equal( axis, vec3( 0.0 ) ) ) ) {

					axis = vec3( vOutputDirection.z, 0.0, - vOutputDirection.x );

				}

				axis = normalize( axis );

				gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
				gl_FragColor.rgb += weights[ 0 ] * getSample( 0.0, axis );

				for ( int i = 1; i < n; i++ ) {

					if ( i >= samples ) {

						break;

					}

					float theta = dTheta * float( i );
					gl_FragColor.rgb += weights[ i ] * getSample( -1.0 * theta, axis );
					gl_FragColor.rgb += weights[ i ] * getSample( theta, axis );

				}

			}
		`,blending:Xn,depthTest:!1,depthWrite:!1})}function Nl(){return new jn({name:"EquirectangularToCubeUV",uniforms:{envMap:{value:null}},vertexShader:Ic(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;

			#include <common>

			void main() {

				vec3 outputDirection = normalize( vOutputDirection );
				vec2 uv = equirectUv( outputDirection );

				gl_FragColor = vec4( texture2D ( envMap, uv ).rgb, 1.0 );

			}
		`,blending:Xn,depthTest:!1,depthWrite:!1})}function Ol(){return new jn({name:"CubemapToCubeUV",uniforms:{envMap:{value:null},flipEnvMap:{value:-1}},vertexShader:Ic(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			uniform float flipEnvMap;

			varying vec3 vOutputDirection;

			uniform samplerCube envMap;

			void main() {

				gl_FragColor = textureCube( envMap, vec3( flipEnvMap * vOutputDirection.x, vOutputDirection.yz ) );

			}
		`,blending:Xn,depthTest:!1,depthWrite:!1})}function Ic(){return`

		precision mediump float;
		precision mediump int;

		attribute float faceIndex;

		varying vec3 vOutputDirection;

		// RH coordinate system; PMREM face-indexing convention
		vec3 getDirection( vec2 uv, float face ) {

			uv = 2.0 * uv - 1.0;

			vec3 direction = vec3( uv, 1.0 );

			if ( face == 0.0 ) {

				direction = direction.zyx; // ( 1, v, u ) pos x

			} else if ( face == 1.0 ) {

				direction = direction.xzy;
				direction.xz *= -1.0; // ( -u, 1, -v ) pos y

			} else if ( face == 2.0 ) {

				direction.x *= -1.0; // ( -u, v, 1 ) pos z

			} else if ( face == 3.0 ) {

				direction = direction.zyx;
				direction.xz *= -1.0; // ( -1, v, -u ) neg x

			} else if ( face == 4.0 ) {

				direction = direction.xzy;
				direction.xy *= -1.0; // ( -u, -1, v ) neg y

			} else if ( face == 5.0 ) {

				direction.z *= -1.0; // ( u, v, -1 ) neg z

			}

			return direction;

		}

		void main() {

			vOutputDirection = getDirection( uv, faceIndex );
			gl_Position = vec4( position, 1.0 );

		}
	`}function V0(n){let e=new WeakMap,t=null;function i(a){if(a&&a.isTexture){const c=a.mapping,l=c===Ua||c===Na,u=c===Yi||c===$i;if(l||u){let f=e.get(a);const d=f!==void 0?f.texture.pmremVersion:0;if(a.isRenderTargetTexture&&a.pmremVersion!==d)return t===null&&(t=new Ll(n)),f=l?t.fromEquirectangular(a,f):t.fromCubemap(a,f),f.texture.pmremVersion=a.pmremVersion,e.set(a,f),f.texture;if(f!==void 0)return f.texture;{const m=a.image;return l&&m&&m.height>0||u&&m&&s(m)?(t===null&&(t=new Ll(n)),f=l?t.fromEquirectangular(a):t.fromCubemap(a),f.texture.pmremVersion=a.pmremVersion,e.set(a,f),a.addEventListener("dispose",r),f.texture):null}}}return a}function s(a){let c=0;const l=6;for(let u=0;u<l;u++)a[u]!==void 0&&c++;return c===l}function r(a){const c=a.target;c.removeEventListener("dispose",r);const l=e.get(c);l!==void 0&&(e.delete(c),l.dispose())}function o(){e=new WeakMap,t!==null&&(t.dispose(),t=null)}return{get:i,dispose:o}}function W0(n){const e={};function t(i){if(e[i]!==void 0)return e[i];let s;switch(i){case"WEBGL_depth_texture":s=n.getExtension("WEBGL_depth_texture")||n.getExtension("MOZ_WEBGL_depth_texture")||n.getExtension("WEBKIT_WEBGL_depth_texture");break;case"EXT_texture_filter_anisotropic":s=n.getExtension("EXT_texture_filter_anisotropic")||n.getExtension("MOZ_EXT_texture_filter_anisotropic")||n.getExtension("WEBKIT_EXT_texture_filter_anisotropic");break;case"WEBGL_compressed_texture_s3tc":s=n.getExtension("WEBGL_compressed_texture_s3tc")||n.getExtension("MOZ_WEBGL_compressed_texture_s3tc")||n.getExtension("WEBKIT_WEBGL_compressed_texture_s3tc");break;case"WEBGL_compressed_texture_pvrtc":s=n.getExtension("WEBGL_compressed_texture_pvrtc")||n.getExtension("WEBKIT_WEBGL_compressed_texture_pvrtc");break;default:s=n.getExtension(i)}return e[i]=s,s}return{has:function(i){return t(i)!==null},init:function(){t("EXT_color_buffer_float"),t("WEBGL_clip_cull_distance"),t("OES_texture_float_linear"),t("EXT_color_buffer_half_float"),t("WEBGL_multisampled_render_to_texture"),t("WEBGL_render_shared_exponent")},get:function(i){const s=t(i);return s===null&&Cr("THREE.WebGLRenderer: "+i+" extension not supported."),s}}}function X0(n,e,t,i){const s={},r=new WeakMap;function o(f){const d=f.target;d.index!==null&&e.remove(d.index);for(const g in d.attributes)e.remove(d.attributes[g]);for(const g in d.morphAttributes){const _=d.morphAttributes[g];for(let h=0,p=_.length;h<p;h++)e.remove(_[h])}d.removeEventListener("dispose",o),delete s[d.id];const m=r.get(d);m&&(e.remove(m),r.delete(d)),i.releaseStatesOfGeometry(d),d.isInstancedBufferGeometry===!0&&delete d._maxInstanceCount,t.memory.geometries--}function a(f,d){return s[d.id]===!0||(d.addEventListener("dispose",o),s[d.id]=!0,t.memory.geometries++),d}function c(f){const d=f.attributes;for(const g in d)e.update(d[g],n.ARRAY_BUFFER);const m=f.morphAttributes;for(const g in m){const _=m[g];for(let h=0,p=_.length;h<p;h++)e.update(_[h],n.ARRAY_BUFFER)}}function l(f){const d=[],m=f.index,g=f.attributes.position;let _=0;if(m!==null){const y=m.array;_=m.version;for(let x=0,b=y.length;x<b;x+=3){const C=y[x+0],w=y[x+1],T=y[x+2];d.push(C,w,w,T,T,C)}}else if(g!==void 0){const y=g.array;_=g.version;for(let x=0,b=y.length/3-1;x<b;x+=3){const C=x+0,w=x+1,T=x+2;d.push(C,w,w,T,T,C)}}else return;const h=new(Bf(d)?Xf:Wf)(d,1);h.version=_;const p=r.get(f);p&&e.remove(p),r.set(f,h)}function u(f){const d=r.get(f);if(d){const m=f.index;m!==null&&d.version<m.version&&l(f)}else l(f);return r.get(f)}return{get:a,update:c,getWireframeAttribute:u}}function Y0(n,e,t){let i;function s(d){i=d}let r,o;function a(d){r=d.type,o=d.bytesPerElement}function c(d,m){n.drawElements(i,m,r,d*o),t.update(m,i,1)}function l(d,m,g){g!==0&&(n.drawElementsInstanced(i,m,r,d*o,g),t.update(m,i,g))}function u(d,m,g){if(g===0)return;e.get("WEBGL_multi_draw").multiDrawElementsWEBGL(i,m,0,r,d,0,g);let h=0;for(let p=0;p<g;p++)h+=m[p];t.update(h,i,1)}function f(d,m,g,_){if(g===0)return;const h=e.get("WEBGL_multi_draw");if(h===null)for(let p=0;p<d.length;p++)l(d[p]/o,m[p],_[p]);else{h.multiDrawElementsInstancedWEBGL(i,m,0,r,d,0,_,0,g);let p=0;for(let y=0;y<g;y++)p+=m[y];for(let y=0;y<_.length;y++)t.update(p,i,_[y])}}this.setMode=s,this.setIndex=a,this.render=c,this.renderInstances=l,this.renderMultiDraw=u,this.renderMultiDrawInstances=f}function $0(n){const e={geometries:0,textures:0},t={frame:0,calls:0,triangles:0,points:0,lines:0};function i(r,o,a){switch(t.calls++,o){case n.TRIANGLES:t.triangles+=a*(r/3);break;case n.LINES:t.lines+=a*(r/2);break;case n.LINE_STRIP:t.lines+=a*(r-1);break;case n.LINE_LOOP:t.lines+=a*r;break;case n.POINTS:t.points+=a*r;break;default:console.error("THREE.WebGLInfo: Unknown draw mode:",o);break}}function s(){t.calls=0,t.triangles=0,t.points=0,t.lines=0}return{memory:e,render:t,programs:null,autoReset:!0,reset:s,update:i}}function q0(n,e,t){const i=new WeakMap,s=new ht;function r(o,a,c){const l=o.morphTargetInfluences,u=a.morphAttributes.position||a.morphAttributes.normal||a.morphAttributes.color,f=u!==void 0?u.length:0;let d=i.get(a);if(d===void 0||d.count!==f){let v=function(){R.dispose(),i.delete(a),a.removeEventListener("dispose",v)};var m=v;d!==void 0&&d.texture.dispose();const g=a.morphAttributes.position!==void 0,_=a.morphAttributes.normal!==void 0,h=a.morphAttributes.color!==void 0,p=a.morphAttributes.position||[],y=a.morphAttributes.normal||[],x=a.morphAttributes.color||[];let b=0;g===!0&&(b=1),_===!0&&(b=2),h===!0&&(b=3);let C=a.attributes.position.count*b,w=1;C>e.maxTextureSize&&(w=Math.ceil(C/e.maxTextureSize),C=e.maxTextureSize);const T=new Float32Array(C*w*4*f),R=new Hf(T,C,w,f);R.type=Cn,R.needsUpdate=!0;const $=b*4;for(let M=0;M<f;M++){const G=p[M],P=y[M],O=x[M],B=C*w*4*M;for(let F=0;F<G.count;F++){const W=F*$;g===!0&&(s.fromBufferAttribute(G,F),T[B+W+0]=s.x,T[B+W+1]=s.y,T[B+W+2]=s.z,T[B+W+3]=0),_===!0&&(s.fromBufferAttribute(P,F),T[B+W+4]=s.x,T[B+W+5]=s.y,T[B+W+6]=s.z,T[B+W+7]=0),h===!0&&(s.fromBufferAttribute(O,F),T[B+W+8]=s.x,T[B+W+9]=s.y,T[B+W+10]=s.z,T[B+W+11]=O.itemSize===4?s.w:1)}}d={count:f,texture:R,size:new rt(C,w)},i.set(a,d),a.addEventListener("dispose",v)}if(o.isInstancedMesh===!0&&o.morphTexture!==null)c.getUniforms().setValue(n,"morphTexture",o.morphTexture,t);else{let g=0;for(let h=0;h<l.length;h++)g+=l[h];const _=a.morphTargetsRelative?1:1-g;c.getUniforms().setValue(n,"morphTargetBaseInfluence",_),c.getUniforms().setValue(n,"morphTargetInfluences",l)}c.getUniforms().setValue(n,"morphTargetsTexture",d.texture,t),c.getUniforms().setValue(n,"morphTargetsTextureSize",d.size)}return{update:r}}function K0(n,e,t,i){let s=new WeakMap;function r(c){const l=i.render.frame,u=c.geometry,f=e.get(c,u);if(s.get(f)!==l&&(e.update(f),s.set(f,l)),c.isInstancedMesh&&(c.hasEventListener("dispose",a)===!1&&c.addEventListener("dispose",a),s.get(c)!==l&&(t.update(c.instanceMatrix,n.ARRAY_BUFFER),c.instanceColor!==null&&t.update(c.instanceColor,n.ARRAY_BUFFER),s.set(c,l))),c.isSkinnedMesh){const d=c.skeleton;s.get(d)!==l&&(d.update(),s.set(d,l))}return f}function o(){s=new WeakMap}function a(c){const l=c.target;l.removeEventListener("dispose",a),t.remove(l.instanceMatrix),l.instanceColor!==null&&t.remove(l.instanceColor)}return{update:r,dispose:o}}class Jf extends Pt{constructor(e,t,i,s,r,o,a,c,l,u=zi){if(u!==zi&&u!==Ki)throw new Error("DepthTexture format must be either THREE.DepthFormat or THREE.DepthStencilFormat");i===void 0&&u===zi&&(i=gi),i===void 0&&u===Ki&&(i=qi),super(null,s,r,o,a,c,u,i,l),this.isDepthTexture=!0,this.image={width:e,height:t},this.magFilter=a!==void 0?a:Et,this.minFilter=c!==void 0?c:Et,this.flipY=!1,this.generateMipmaps=!1,this.compareFunction=null}copy(e){return super.copy(e),this.compareFunction=e.compareFunction,this}toJSON(e){const t=super.toJSON(e);return this.compareFunction!==null&&(t.compareFunction=this.compareFunction),t}}const Qf=new Pt,Fl=new Jf(1,1),ed=new Hf,td=new Np,nd=new qf,Bl=[],kl=[],Hl=new Float32Array(16),zl=new Float32Array(9),Gl=new Float32Array(4);function ns(n,e,t){const i=n[0];if(i<=0||i>0)return n;const s=e*t;let r=Bl[s];if(r===void 0&&(r=new Float32Array(s),Bl[s]=r),e!==0){i.toArray(r,0);for(let o=1,a=0;o!==e;++o)a+=t,n[o].toArray(r,a)}return r}function yt(n,e){if(n.length!==e.length)return!1;for(let t=0,i=n.length;t<i;t++)if(n[t]!==e[t])return!1;return!0}function St(n,e){for(let t=0,i=e.length;t<i;t++)n[t]=e[t]}function fo(n,e){let t=kl[e];t===void 0&&(t=new Int32Array(e),kl[e]=t);for(let i=0;i!==e;++i)t[i]=n.allocateTextureUnit();return t}function j0(n,e){const t=this.cache;t[0]!==e&&(n.uniform1f(this.addr,e),t[0]=e)}function Z0(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(n.uniform2f(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(yt(t,e))return;n.uniform2fv(this.addr,e),St(t,e)}}function J0(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(n.uniform3f(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else if(e.r!==void 0)(t[0]!==e.r||t[1]!==e.g||t[2]!==e.b)&&(n.uniform3f(this.addr,e.r,e.g,e.b),t[0]=e.r,t[1]=e.g,t[2]=e.b);else{if(yt(t,e))return;n.uniform3fv(this.addr,e),St(t,e)}}function Q0(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(n.uniform4f(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(yt(t,e))return;n.uniform4fv(this.addr,e),St(t,e)}}function e_(n,e){const t=this.cache,i=e.elements;if(i===void 0){if(yt(t,e))return;n.uniformMatrix2fv(this.addr,!1,e),St(t,e)}else{if(yt(t,i))return;Gl.set(i),n.uniformMatrix2fv(this.addr,!1,Gl),St(t,i)}}function t_(n,e){const t=this.cache,i=e.elements;if(i===void 0){if(yt(t,e))return;n.uniformMatrix3fv(this.addr,!1,e),St(t,e)}else{if(yt(t,i))return;zl.set(i),n.uniformMatrix3fv(this.addr,!1,zl),St(t,i)}}function n_(n,e){const t=this.cache,i=e.elements;if(i===void 0){if(yt(t,e))return;n.uniformMatrix4fv(this.addr,!1,e),St(t,e)}else{if(yt(t,i))return;Hl.set(i),n.uniformMatrix4fv(this.addr,!1,Hl),St(t,i)}}function i_(n,e){const t=this.cache;t[0]!==e&&(n.uniform1i(this.addr,e),t[0]=e)}function s_(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(n.uniform2i(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(yt(t,e))return;n.uniform2iv(this.addr,e),St(t,e)}}function r_(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(n.uniform3i(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else{if(yt(t,e))return;n.uniform3iv(this.addr,e),St(t,e)}}function o_(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(n.uniform4i(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(yt(t,e))return;n.uniform4iv(this.addr,e),St(t,e)}}function a_(n,e){const t=this.cache;t[0]!==e&&(n.uniform1ui(this.addr,e),t[0]=e)}function c_(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y)&&(n.uniform2ui(this.addr,e.x,e.y),t[0]=e.x,t[1]=e.y);else{if(yt(t,e))return;n.uniform2uiv(this.addr,e),St(t,e)}}function l_(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z)&&(n.uniform3ui(this.addr,e.x,e.y,e.z),t[0]=e.x,t[1]=e.y,t[2]=e.z);else{if(yt(t,e))return;n.uniform3uiv(this.addr,e),St(t,e)}}function u_(n,e){const t=this.cache;if(e.x!==void 0)(t[0]!==e.x||t[1]!==e.y||t[2]!==e.z||t[3]!==e.w)&&(n.uniform4ui(this.addr,e.x,e.y,e.z,e.w),t[0]=e.x,t[1]=e.y,t[2]=e.z,t[3]=e.w);else{if(yt(t,e))return;n.uniform4uiv(this.addr,e),St(t,e)}}function f_(n,e,t){const i=this.cache,s=t.allocateTextureUnit();i[0]!==s&&(n.uniform1i(this.addr,s),i[0]=s);let r;this.type===n.SAMPLER_2D_SHADOW?(Fl.compareFunction=Ff,r=Fl):r=Qf,t.setTexture2D(e||r,s)}function d_(n,e,t){const i=this.cache,s=t.allocateTextureUnit();i[0]!==s&&(n.uniform1i(this.addr,s),i[0]=s),t.setTexture3D(e||td,s)}function h_(n,e,t){const i=this.cache,s=t.allocateTextureUnit();i[0]!==s&&(n.uniform1i(this.addr,s),i[0]=s),t.setTextureCube(e||nd,s)}function p_(n,e,t){const i=this.cache,s=t.allocateTextureUnit();i[0]!==s&&(n.uniform1i(this.addr,s),i[0]=s),t.setTexture2DArray(e||ed,s)}function m_(n){switch(n){case 5126:return j0;case 35664:return Z0;case 35665:return J0;case 35666:return Q0;case 35674:return e_;case 35675:return t_;case 35676:return n_;case 5124:case 35670:return i_;case 35667:case 35671:return s_;case 35668:case 35672:return r_;case 35669:case 35673:return o_;case 5125:return a_;case 36294:return c_;case 36295:return l_;case 36296:return u_;case 35678:case 36198:case 36298:case 36306:case 35682:return f_;case 35679:case 36299:case 36307:return d_;case 35680:case 36300:case 36308:case 36293:return h_;case 36289:case 36303:case 36311:case 36292:return p_}}function g_(n,e){n.uniform1fv(this.addr,e)}function __(n,e){const t=ns(e,this.size,2);n.uniform2fv(this.addr,t)}function v_(n,e){const t=ns(e,this.size,3);n.uniform3fv(this.addr,t)}function x_(n,e){const t=ns(e,this.size,4);n.uniform4fv(this.addr,t)}function y_(n,e){const t=ns(e,this.size,4);n.uniformMatrix2fv(this.addr,!1,t)}function S_(n,e){const t=ns(e,this.size,9);n.uniformMatrix3fv(this.addr,!1,t)}function M_(n,e){const t=ns(e,this.size,16);n.uniformMatrix4fv(this.addr,!1,t)}function E_(n,e){n.uniform1iv(this.addr,e)}function b_(n,e){n.uniform2iv(this.addr,e)}function T_(n,e){n.uniform3iv(this.addr,e)}function A_(n,e){n.uniform4iv(this.addr,e)}function w_(n,e){n.uniform1uiv(this.addr,e)}function C_(n,e){n.uniform2uiv(this.addr,e)}function R_(n,e){n.uniform3uiv(this.addr,e)}function I_(n,e){n.uniform4uiv(this.addr,e)}function P_(n,e,t){const i=this.cache,s=e.length,r=fo(t,s);yt(i,r)||(n.uniform1iv(this.addr,r),St(i,r));for(let o=0;o!==s;++o)t.setTexture2D(e[o]||Qf,r[o])}function D_(n,e,t){const i=this.cache,s=e.length,r=fo(t,s);yt(i,r)||(n.uniform1iv(this.addr,r),St(i,r));for(let o=0;o!==s;++o)t.setTexture3D(e[o]||td,r[o])}function L_(n,e,t){const i=this.cache,s=e.length,r=fo(t,s);yt(i,r)||(n.uniform1iv(this.addr,r),St(i,r));for(let o=0;o!==s;++o)t.setTextureCube(e[o]||nd,r[o])}function U_(n,e,t){const i=this.cache,s=e.length,r=fo(t,s);yt(i,r)||(n.uniform1iv(this.addr,r),St(i,r));for(let o=0;o!==s;++o)t.setTexture2DArray(e[o]||ed,r[o])}function N_(n){switch(n){case 5126:return g_;case 35664:return __;case 35665:return v_;case 35666:return x_;case 35674:return y_;case 35675:return S_;case 35676:return M_;case 5124:case 35670:return E_;case 35667:case 35671:return b_;case 35668:case 35672:return T_;case 35669:case 35673:return A_;case 5125:return w_;case 36294:return C_;case 36295:return R_;case 36296:return I_;case 35678:case 36198:case 36298:case 36306:case 35682:return P_;case 35679:case 36299:case 36307:return D_;case 35680:case 36300:case 36308:case 36293:return L_;case 36289:case 36303:case 36311:case 36292:return U_}}class O_{constructor(e,t,i){this.id=e,this.addr=i,this.cache=[],this.type=t.type,this.setValue=m_(t.type)}}class F_{constructor(e,t,i){this.id=e,this.addr=i,this.cache=[],this.type=t.type,this.size=t.size,this.setValue=N_(t.type)}}class B_{constructor(e){this.id=e,this.seq=[],this.map={}}setValue(e,t,i){const s=this.seq;for(let r=0,o=s.length;r!==o;++r){const a=s[r];a.setValue(e,t[a.id],i)}}}const ca=/(\w+)(\])?(\[|\.)?/g;function Vl(n,e){n.seq.push(e),n.map[e.id]=e}function k_(n,e,t){const i=n.name,s=i.length;for(ca.lastIndex=0;;){const r=ca.exec(i),o=ca.lastIndex;let a=r[1];const c=r[2]==="]",l=r[3];if(c&&(a=a|0),l===void 0||l==="["&&o+2===s){Vl(t,l===void 0?new O_(a,n,e):new F_(a,n,e));break}else{let f=t.map[a];f===void 0&&(f=new B_(a),Vl(t,f)),t=f}}}class Rr{constructor(e,t){this.seq=[],this.map={};const i=e.getProgramParameter(t,e.ACTIVE_UNIFORMS);for(let s=0;s<i;++s){const r=e.getActiveUniform(t,s),o=e.getUniformLocation(t,r.name);k_(r,o,this)}}setValue(e,t,i,s){const r=this.map[t];r!==void 0&&r.setValue(e,i,s)}setOptional(e,t,i){const s=t[i];s!==void 0&&this.setValue(e,i,s)}static upload(e,t,i,s){for(let r=0,o=t.length;r!==o;++r){const a=t[r],c=i[a.id];c.needsUpdate!==!1&&a.setValue(e,c.value,s)}}static seqWithValue(e,t){const i=[];for(let s=0,r=e.length;s!==r;++s){const o=e[s];o.id in t&&i.push(o)}return i}}function Wl(n,e,t){const i=n.createShader(e);return n.shaderSource(i,t),n.compileShader(i),i}const H_=37297;let z_=0;function G_(n,e){const t=n.split(`
`),i=[],s=Math.max(e-6,0),r=Math.min(e+6,t.length);for(let o=s;o<r;o++){const a=o+1;i.push(`${a===e?">":" "} ${a}: ${t[o]}`)}return i.join(`
`)}function V_(n){const e=Qe.getPrimaries(Qe.workingColorSpace),t=Qe.getPrimaries(n);let i;switch(e===t?i="":e===zr&&t===Hr?i="LinearDisplayP3ToLinearSRGB":e===Hr&&t===zr&&(i="LinearSRGBToLinearDisplayP3"),n){case Qn:case lo:return[i,"LinearTransferOETF"];case un:case Rc:return[i,"sRGBTransferOETF"];default:return console.warn("THREE.WebGLProgram: Unsupported color space:",n),[i,"LinearTransferOETF"]}}function Xl(n,e,t){const i=n.getShaderParameter(e,n.COMPILE_STATUS),s=n.getShaderInfoLog(e).trim();if(i&&s==="")return"";const r=/ERROR: 0:(\d+)/.exec(s);if(r){const o=parseInt(r[1]);return t.toUpperCase()+`

`+s+`

`+G_(n.getShaderSource(e),o)}else return s}function W_(n,e){const t=V_(e);return`vec4 ${n}( vec4 value ) { return ${t[0]}( ${t[1]}( value ) ); }`}function X_(n,e){let t;switch(e){case op:t="Linear";break;case ap:t="Reinhard";break;case cp:t="Cineon";break;case lp:t="ACESFilmic";break;case fp:t="AgX";break;case dp:t="Neutral";break;case up:t="Custom";break;default:console.warn("THREE.WebGLProgram: Unsupported toneMapping:",e),t="Linear"}return"vec3 "+n+"( vec3 color ) { return "+t+"ToneMapping( color ); }"}const fr=new z;function Y_(){Qe.getLuminanceCoefficients(fr);const n=fr.x.toFixed(4),e=fr.y.toFixed(4),t=fr.z.toFixed(4);return["float luminance( const in vec3 rgb ) {",`	const vec3 weights = vec3( ${n}, ${e}, ${t} );`,"	return dot( weights, rgb );","}"].join(`
`)}function $_(n){return[n.extensionClipCullDistance?"#extension GL_ANGLE_clip_cull_distance : require":"",n.extensionMultiDraw?"#extension GL_ANGLE_multi_draw : require":""].filter(hs).join(`
`)}function q_(n){const e=[];for(const t in n){const i=n[t];i!==!1&&e.push("#define "+t+" "+i)}return e.join(`
`)}function K_(n,e){const t={},i=n.getProgramParameter(e,n.ACTIVE_ATTRIBUTES);for(let s=0;s<i;s++){const r=n.getActiveAttrib(e,s),o=r.name;let a=1;r.type===n.FLOAT_MAT2&&(a=2),r.type===n.FLOAT_MAT3&&(a=3),r.type===n.FLOAT_MAT4&&(a=4),t[o]={type:r.type,location:n.getAttribLocation(e,o),locationSize:a}}return t}function hs(n){return n!==""}function Yl(n,e){const t=e.numSpotLightShadows+e.numSpotLightMaps-e.numSpotLightShadowsWithMaps;return n.replace(/NUM_DIR_LIGHTS/g,e.numDirLights).replace(/NUM_SPOT_LIGHTS/g,e.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g,e.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g,t).replace(/NUM_RECT_AREA_LIGHTS/g,e.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g,e.numPointLights).replace(/NUM_HEMI_LIGHTS/g,e.numHemiLights).replace(/NUM_DIR_LIGHT_SHADOWS/g,e.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g,e.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g,e.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g,e.numPointLightShadows)}function $l(n,e){return n.replace(/NUM_CLIPPING_PLANES/g,e.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g,e.numClippingPlanes-e.numClipIntersection)}const j_=/^[ \t]*#include +<([\w\d./]+)>/gm;function fc(n){return n.replace(j_,J_)}const Z_=new Map;function J_(n,e){let t=Ue[e];if(t===void 0){const i=Z_.get(e);if(i!==void 0)t=Ue[i],console.warn('THREE.WebGLRenderer: Shader chunk "%s" has been deprecated. Use "%s" instead.',e,i);else throw new Error("Can not resolve #include <"+e+">")}return fc(t)}const Q_=/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;function ql(n){return n.replace(Q_,ev)}function ev(n,e,t,i){let s="";for(let r=parseInt(e);r<parseInt(t);r++)s+=i.replace(/\[\s*i\s*\]/g,"[ "+r+" ]").replace(/UNROLLED_LOOP_INDEX/g,r);return s}function Kl(n){let e=`precision ${n.precision} float;
	precision ${n.precision} int;
	precision ${n.precision} sampler2D;
	precision ${n.precision} samplerCube;
	precision ${n.precision} sampler3D;
	precision ${n.precision} sampler2DArray;
	precision ${n.precision} sampler2DShadow;
	precision ${n.precision} samplerCubeShadow;
	precision ${n.precision} sampler2DArrayShadow;
	precision ${n.precision} isampler2D;
	precision ${n.precision} isampler3D;
	precision ${n.precision} isamplerCube;
	precision ${n.precision} isampler2DArray;
	precision ${n.precision} usampler2D;
	precision ${n.precision} usampler3D;
	precision ${n.precision} usamplerCube;
	precision ${n.precision} usampler2DArray;
	`;return n.precision==="highp"?e+=`
#define HIGH_PRECISION`:n.precision==="mediump"?e+=`
#define MEDIUM_PRECISION`:n.precision==="lowp"&&(e+=`
#define LOW_PRECISION`),e}function tv(n){let e="SHADOWMAP_TYPE_BASIC";return n.shadowMapType===bf?e="SHADOWMAP_TYPE_PCF":n.shadowMapType===kh?e="SHADOWMAP_TYPE_PCF_SOFT":n.shadowMapType===bn&&(e="SHADOWMAP_TYPE_VSM"),e}function nv(n){let e="ENVMAP_TYPE_CUBE";if(n.envMap)switch(n.envMapMode){case Yi:case $i:e="ENVMAP_TYPE_CUBE";break;case co:e="ENVMAP_TYPE_CUBE_UV";break}return e}function iv(n){let e="ENVMAP_MODE_REFLECTION";return n.envMap&&n.envMapMode===$i&&(e="ENVMAP_MODE_REFRACTION"),e}function sv(n){let e="ENVMAP_BLENDING_NONE";if(n.envMap)switch(n.combine){case Tf:e="ENVMAP_BLENDING_MULTIPLY";break;case sp:e="ENVMAP_BLENDING_MIX";break;case rp:e="ENVMAP_BLENDING_ADD";break}return e}function rv(n){const e=n.envMapCubeUVHeight;if(e===null)return null;const t=Math.log2(e)-2,i=1/e;return{texelWidth:1/(3*Math.max(Math.pow(2,t),112)),texelHeight:i,maxMip:t}}function ov(n,e,t,i){const s=n.getContext(),r=t.defines;let o=t.vertexShader,a=t.fragmentShader;const c=tv(t),l=nv(t),u=iv(t),f=sv(t),d=rv(t),m=$_(t),g=q_(r),_=s.createProgram();let h,p,y=t.glslVersion?"#version "+t.glslVersion+`
`:"";t.isRawShaderMaterial?(h=["#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,g].filter(hs).join(`
`),h.length>0&&(h+=`
`),p=["#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,g].filter(hs).join(`
`),p.length>0&&(p+=`
`)):(h=[Kl(t),"#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,g,t.extensionClipCullDistance?"#define USE_CLIP_DISTANCE":"",t.batching?"#define USE_BATCHING":"",t.batchingColor?"#define USE_BATCHING_COLOR":"",t.instancing?"#define USE_INSTANCING":"",t.instancingColor?"#define USE_INSTANCING_COLOR":"",t.instancingMorph?"#define USE_INSTANCING_MORPH":"",t.useFog&&t.fog?"#define USE_FOG":"",t.useFog&&t.fogExp2?"#define FOG_EXP2":"",t.map?"#define USE_MAP":"",t.envMap?"#define USE_ENVMAP":"",t.envMap?"#define "+u:"",t.lightMap?"#define USE_LIGHTMAP":"",t.aoMap?"#define USE_AOMAP":"",t.bumpMap?"#define USE_BUMPMAP":"",t.normalMap?"#define USE_NORMALMAP":"",t.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",t.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",t.displacementMap?"#define USE_DISPLACEMENTMAP":"",t.emissiveMap?"#define USE_EMISSIVEMAP":"",t.anisotropy?"#define USE_ANISOTROPY":"",t.anisotropyMap?"#define USE_ANISOTROPYMAP":"",t.clearcoatMap?"#define USE_CLEARCOATMAP":"",t.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",t.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",t.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",t.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",t.specularMap?"#define USE_SPECULARMAP":"",t.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",t.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",t.roughnessMap?"#define USE_ROUGHNESSMAP":"",t.metalnessMap?"#define USE_METALNESSMAP":"",t.alphaMap?"#define USE_ALPHAMAP":"",t.alphaHash?"#define USE_ALPHAHASH":"",t.transmission?"#define USE_TRANSMISSION":"",t.transmissionMap?"#define USE_TRANSMISSIONMAP":"",t.thicknessMap?"#define USE_THICKNESSMAP":"",t.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",t.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",t.mapUv?"#define MAP_UV "+t.mapUv:"",t.alphaMapUv?"#define ALPHAMAP_UV "+t.alphaMapUv:"",t.lightMapUv?"#define LIGHTMAP_UV "+t.lightMapUv:"",t.aoMapUv?"#define AOMAP_UV "+t.aoMapUv:"",t.emissiveMapUv?"#define EMISSIVEMAP_UV "+t.emissiveMapUv:"",t.bumpMapUv?"#define BUMPMAP_UV "+t.bumpMapUv:"",t.normalMapUv?"#define NORMALMAP_UV "+t.normalMapUv:"",t.displacementMapUv?"#define DISPLACEMENTMAP_UV "+t.displacementMapUv:"",t.metalnessMapUv?"#define METALNESSMAP_UV "+t.metalnessMapUv:"",t.roughnessMapUv?"#define ROUGHNESSMAP_UV "+t.roughnessMapUv:"",t.anisotropyMapUv?"#define ANISOTROPYMAP_UV "+t.anisotropyMapUv:"",t.clearcoatMapUv?"#define CLEARCOATMAP_UV "+t.clearcoatMapUv:"",t.clearcoatNormalMapUv?"#define CLEARCOAT_NORMALMAP_UV "+t.clearcoatNormalMapUv:"",t.clearcoatRoughnessMapUv?"#define CLEARCOAT_ROUGHNESSMAP_UV "+t.clearcoatRoughnessMapUv:"",t.iridescenceMapUv?"#define IRIDESCENCEMAP_UV "+t.iridescenceMapUv:"",t.iridescenceThicknessMapUv?"#define IRIDESCENCE_THICKNESSMAP_UV "+t.iridescenceThicknessMapUv:"",t.sheenColorMapUv?"#define SHEEN_COLORMAP_UV "+t.sheenColorMapUv:"",t.sheenRoughnessMapUv?"#define SHEEN_ROUGHNESSMAP_UV "+t.sheenRoughnessMapUv:"",t.specularMapUv?"#define SPECULARMAP_UV "+t.specularMapUv:"",t.specularColorMapUv?"#define SPECULAR_COLORMAP_UV "+t.specularColorMapUv:"",t.specularIntensityMapUv?"#define SPECULAR_INTENSITYMAP_UV "+t.specularIntensityMapUv:"",t.transmissionMapUv?"#define TRANSMISSIONMAP_UV "+t.transmissionMapUv:"",t.thicknessMapUv?"#define THICKNESSMAP_UV "+t.thicknessMapUv:"",t.vertexTangents&&t.flatShading===!1?"#define USE_TANGENT":"",t.vertexColors?"#define USE_COLOR":"",t.vertexAlphas?"#define USE_COLOR_ALPHA":"",t.vertexUv1s?"#define USE_UV1":"",t.vertexUv2s?"#define USE_UV2":"",t.vertexUv3s?"#define USE_UV3":"",t.pointsUvs?"#define USE_POINTS_UV":"",t.flatShading?"#define FLAT_SHADED":"",t.skinning?"#define USE_SKINNING":"",t.morphTargets?"#define USE_MORPHTARGETS":"",t.morphNormals&&t.flatShading===!1?"#define USE_MORPHNORMALS":"",t.morphColors?"#define USE_MORPHCOLORS":"",t.morphTargetsCount>0?"#define MORPHTARGETS_TEXTURE_STRIDE "+t.morphTextureStride:"",t.morphTargetsCount>0?"#define MORPHTARGETS_COUNT "+t.morphTargetsCount:"",t.doubleSided?"#define DOUBLE_SIDED":"",t.flipSided?"#define FLIP_SIDED":"",t.shadowMapEnabled?"#define USE_SHADOWMAP":"",t.shadowMapEnabled?"#define "+c:"",t.sizeAttenuation?"#define USE_SIZEATTENUATION":"",t.numLightProbes>0?"#define USE_LIGHT_PROBES":"",t.logarithmicDepthBuffer?"#define USE_LOGDEPTHBUF":"",t.reverseDepthBuffer?"#define USE_REVERSEDEPTHBUF":"","uniform mat4 modelMatrix;","uniform mat4 modelViewMatrix;","uniform mat4 projectionMatrix;","uniform mat4 viewMatrix;","uniform mat3 normalMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;","#ifdef USE_INSTANCING","	attribute mat4 instanceMatrix;","#endif","#ifdef USE_INSTANCING_COLOR","	attribute vec3 instanceColor;","#endif","#ifdef USE_INSTANCING_MORPH","	uniform sampler2D morphTexture;","#endif","attribute vec3 position;","attribute vec3 normal;","attribute vec2 uv;","#ifdef USE_UV1","	attribute vec2 uv1;","#endif","#ifdef USE_UV2","	attribute vec2 uv2;","#endif","#ifdef USE_UV3","	attribute vec2 uv3;","#endif","#ifdef USE_TANGENT","	attribute vec4 tangent;","#endif","#if defined( USE_COLOR_ALPHA )","	attribute vec4 color;","#elif defined( USE_COLOR )","	attribute vec3 color;","#endif","#ifdef USE_SKINNING","	attribute vec4 skinIndex;","	attribute vec4 skinWeight;","#endif",`
`].filter(hs).join(`
`),p=[Kl(t),"#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,g,t.useFog&&t.fog?"#define USE_FOG":"",t.useFog&&t.fogExp2?"#define FOG_EXP2":"",t.alphaToCoverage?"#define ALPHA_TO_COVERAGE":"",t.map?"#define USE_MAP":"",t.matcap?"#define USE_MATCAP":"",t.envMap?"#define USE_ENVMAP":"",t.envMap?"#define "+l:"",t.envMap?"#define "+u:"",t.envMap?"#define "+f:"",d?"#define CUBEUV_TEXEL_WIDTH "+d.texelWidth:"",d?"#define CUBEUV_TEXEL_HEIGHT "+d.texelHeight:"",d?"#define CUBEUV_MAX_MIP "+d.maxMip+".0":"",t.lightMap?"#define USE_LIGHTMAP":"",t.aoMap?"#define USE_AOMAP":"",t.bumpMap?"#define USE_BUMPMAP":"",t.normalMap?"#define USE_NORMALMAP":"",t.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",t.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",t.emissiveMap?"#define USE_EMISSIVEMAP":"",t.anisotropy?"#define USE_ANISOTROPY":"",t.anisotropyMap?"#define USE_ANISOTROPYMAP":"",t.clearcoat?"#define USE_CLEARCOAT":"",t.clearcoatMap?"#define USE_CLEARCOATMAP":"",t.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",t.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",t.dispersion?"#define USE_DISPERSION":"",t.iridescence?"#define USE_IRIDESCENCE":"",t.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",t.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",t.specularMap?"#define USE_SPECULARMAP":"",t.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",t.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",t.roughnessMap?"#define USE_ROUGHNESSMAP":"",t.metalnessMap?"#define USE_METALNESSMAP":"",t.alphaMap?"#define USE_ALPHAMAP":"",t.alphaTest?"#define USE_ALPHATEST":"",t.alphaHash?"#define USE_ALPHAHASH":"",t.sheen?"#define USE_SHEEN":"",t.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",t.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",t.transmission?"#define USE_TRANSMISSION":"",t.transmissionMap?"#define USE_TRANSMISSIONMAP":"",t.thicknessMap?"#define USE_THICKNESSMAP":"",t.vertexTangents&&t.flatShading===!1?"#define USE_TANGENT":"",t.vertexColors||t.instancingColor||t.batchingColor?"#define USE_COLOR":"",t.vertexAlphas?"#define USE_COLOR_ALPHA":"",t.vertexUv1s?"#define USE_UV1":"",t.vertexUv2s?"#define USE_UV2":"",t.vertexUv3s?"#define USE_UV3":"",t.pointsUvs?"#define USE_POINTS_UV":"",t.gradientMap?"#define USE_GRADIENTMAP":"",t.flatShading?"#define FLAT_SHADED":"",t.doubleSided?"#define DOUBLE_SIDED":"",t.flipSided?"#define FLIP_SIDED":"",t.shadowMapEnabled?"#define USE_SHADOWMAP":"",t.shadowMapEnabled?"#define "+c:"",t.premultipliedAlpha?"#define PREMULTIPLIED_ALPHA":"",t.numLightProbes>0?"#define USE_LIGHT_PROBES":"",t.decodeVideoTexture?"#define DECODE_VIDEO_TEXTURE":"",t.logarithmicDepthBuffer?"#define USE_LOGDEPTHBUF":"",t.reverseDepthBuffer?"#define USE_REVERSEDEPTHBUF":"","uniform mat4 viewMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;",t.toneMapping!==Yn?"#define TONE_MAPPING":"",t.toneMapping!==Yn?Ue.tonemapping_pars_fragment:"",t.toneMapping!==Yn?X_("toneMapping",t.toneMapping):"",t.dithering?"#define DITHERING":"",t.opaque?"#define OPAQUE":"",Ue.colorspace_pars_fragment,W_("linearToOutputTexel",t.outputColorSpace),Y_(),t.useDepthPacking?"#define DEPTH_PACKING "+t.depthPacking:"",`
`].filter(hs).join(`
`)),o=fc(o),o=Yl(o,t),o=$l(o,t),a=fc(a),a=Yl(a,t),a=$l(a,t),o=ql(o),a=ql(a),t.isRawShaderMaterial!==!0&&(y=`#version 300 es
`,h=[m,"#define attribute in","#define varying out","#define texture2D texture"].join(`
`)+`
`+h,p=["#define varying in",t.glslVersion===dl?"":"layout(location = 0) out highp vec4 pc_fragColor;",t.glslVersion===dl?"":"#define gl_FragColor pc_fragColor","#define gl_FragDepthEXT gl_FragDepth","#define texture2D texture","#define textureCube texture","#define texture2DProj textureProj","#define texture2DLodEXT textureLod","#define texture2DProjLodEXT textureProjLod","#define textureCubeLodEXT textureLod","#define texture2DGradEXT textureGrad","#define texture2DProjGradEXT textureProjGrad","#define textureCubeGradEXT textureGrad"].join(`
`)+`
`+p);const x=y+h+o,b=y+p+a,C=Wl(s,s.VERTEX_SHADER,x),w=Wl(s,s.FRAGMENT_SHADER,b);s.attachShader(_,C),s.attachShader(_,w),t.index0AttributeName!==void 0?s.bindAttribLocation(_,0,t.index0AttributeName):t.morphTargets===!0&&s.bindAttribLocation(_,0,"position"),s.linkProgram(_);function T(M){if(n.debug.checkShaderErrors){const G=s.getProgramInfoLog(_).trim(),P=s.getShaderInfoLog(C).trim(),O=s.getShaderInfoLog(w).trim();let B=!0,F=!0;if(s.getProgramParameter(_,s.LINK_STATUS)===!1)if(B=!1,typeof n.debug.onShaderError=="function")n.debug.onShaderError(s,_,C,w);else{const W=Xl(s,C,"vertex"),N=Xl(s,w,"fragment");console.error("THREE.WebGLProgram: Shader Error "+s.getError()+" - VALIDATE_STATUS "+s.getProgramParameter(_,s.VALIDATE_STATUS)+`

Material Name: `+M.name+`
Material Type: `+M.type+`

Program Info Log: `+G+`
`+W+`
`+N)}else G!==""?console.warn("THREE.WebGLProgram: Program Info Log:",G):(P===""||O==="")&&(F=!1);F&&(M.diagnostics={runnable:B,programLog:G,vertexShader:{log:P,prefix:h},fragmentShader:{log:O,prefix:p}})}s.deleteShader(C),s.deleteShader(w),R=new Rr(s,_),$=K_(s,_)}let R;this.getUniforms=function(){return R===void 0&&T(this),R};let $;this.getAttributes=function(){return $===void 0&&T(this),$};let v=t.rendererExtensionParallelShaderCompile===!1;return this.isReady=function(){return v===!1&&(v=s.getProgramParameter(_,H_)),v},this.destroy=function(){i.releaseStatesOfProgram(this),s.deleteProgram(_),this.program=void 0},this.type=t.shaderType,this.name=t.shaderName,this.id=z_++,this.cacheKey=e,this.usedTimes=1,this.program=_,this.vertexShader=C,this.fragmentShader=w,this}let av=0;class cv{constructor(){this.shaderCache=new Map,this.materialCache=new Map}update(e){const t=e.vertexShader,i=e.fragmentShader,s=this._getShaderStage(t),r=this._getShaderStage(i),o=this._getShaderCacheForMaterial(e);return o.has(s)===!1&&(o.add(s),s.usedTimes++),o.has(r)===!1&&(o.add(r),r.usedTimes++),this}remove(e){const t=this.materialCache.get(e);for(const i of t)i.usedTimes--,i.usedTimes===0&&this.shaderCache.delete(i.code);return this.materialCache.delete(e),this}getVertexShaderID(e){return this._getShaderStage(e.vertexShader).id}getFragmentShaderID(e){return this._getShaderStage(e.fragmentShader).id}dispose(){this.shaderCache.clear(),this.materialCache.clear()}_getShaderCacheForMaterial(e){const t=this.materialCache;let i=t.get(e);return i===void 0&&(i=new Set,t.set(e,i)),i}_getShaderStage(e){const t=this.shaderCache;let i=t.get(e);return i===void 0&&(i=new lv(e),t.set(e,i)),i}}class lv{constructor(e){this.id=av++,this.code=e,this.usedTimes=0}}function uv(n,e,t,i,s,r,o){const a=new Gf,c=new cv,l=new Set,u=[],f=s.logarithmicDepthBuffer,d=s.reverseDepthBuffer,m=s.vertexTextures;let g=s.precision;const _={MeshDepthMaterial:"depth",MeshDistanceMaterial:"distanceRGBA",MeshNormalMaterial:"normal",MeshBasicMaterial:"basic",MeshLambertMaterial:"lambert",MeshPhongMaterial:"phong",MeshToonMaterial:"toon",MeshStandardMaterial:"physical",MeshPhysicalMaterial:"physical",MeshMatcapMaterial:"matcap",LineBasicMaterial:"basic",LineDashedMaterial:"dashed",PointsMaterial:"points",ShadowMaterial:"shadow",SpriteMaterial:"sprite"};function h(v){return l.add(v),v===0?"uv":`uv${v}`}function p(v,M,G,P,O){const B=P.fog,F=O.geometry,W=v.isMeshStandardMaterial?P.environment:null,N=(v.isMeshStandardMaterial?t:e).get(v.envMap||W),J=N&&N.mapping===co?N.image.height:null,se=_[v.type];v.precision!==null&&(g=s.getMaxPrecision(v.precision),g!==v.precision&&console.warn("THREE.WebGLProgram.getParameters:",v.precision,"not supported, using",g,"instead."));const ne=F.morphAttributes.position||F.morphAttributes.normal||F.morphAttributes.color,ye=ne!==void 0?ne.length:0;let Le=0;F.morphAttributes.position!==void 0&&(Le=1),F.morphAttributes.normal!==void 0&&(Le=2),F.morphAttributes.color!==void 0&&(Le=3);let Y,Q,_e,de;if(se){const Ut=fn[se];Y=Ut.vertexShader,Q=Ut.fragmentShader}else Y=v.vertexShader,Q=v.fragmentShader,c.update(v),_e=c.getVertexShaderID(v),de=c.getFragmentShaderID(v);const Ie=n.getRenderTarget(),be=O.isInstancedMesh===!0,ke=O.isBatchedMesh===!0,Ve=!!v.map,We=!!v.matcap,I=!!N,zt=!!v.aoMap,ze=!!v.lightMap,$e=!!v.bumpMap,we=!!v.normalMap,at=!!v.displacementMap,Pe=!!v.emissiveMap,A=!!v.metalnessMap,S=!!v.roughnessMap,k=v.anisotropy>0,K=v.clearcoat>0,Z=v.dispersion>0,q=v.iridescence>0,Se=v.sheen>0,ae=v.transmission>0,he=k&&!!v.anisotropyMap,qe=K&&!!v.clearcoatMap,ee=K&&!!v.clearcoatNormalMap,pe=K&&!!v.clearcoatRoughnessMap,Ce=q&&!!v.iridescenceMap,Re=q&&!!v.iridescenceThicknessMap,me=Se&&!!v.sheenColorMap,Ge=Se&&!!v.sheenRoughnessMap,De=!!v.specularMap,ot=!!v.specularColorMap,D=!!v.specularIntensityMap,ue=ae&&!!v.transmissionMap,X=ae&&!!v.thicknessMap,j=!!v.gradientMap,ce=!!v.alphaMap,fe=v.alphaTest>0,Xe=!!v.alphaHash,mt=!!v.extensions;let Lt=Yn;v.toneMapped&&(Ie===null||Ie.isXRRenderTarget===!0)&&(Lt=n.toneMapping);const Ke={shaderID:se,shaderType:v.type,shaderName:v.name,vertexShader:Y,fragmentShader:Q,defines:v.defines,customVertexShaderID:_e,customFragmentShaderID:de,isRawShaderMaterial:v.isRawShaderMaterial===!0,glslVersion:v.glslVersion,precision:g,batching:ke,batchingColor:ke&&O._colorsTexture!==null,instancing:be,instancingColor:be&&O.instanceColor!==null,instancingMorph:be&&O.morphTexture!==null,supportsVertexTextures:m,outputColorSpace:Ie===null?n.outputColorSpace:Ie.isXRRenderTarget===!0?Ie.texture.colorSpace:Qn,alphaToCoverage:!!v.alphaToCoverage,map:Ve,matcap:We,envMap:I,envMapMode:I&&N.mapping,envMapCubeUVHeight:J,aoMap:zt,lightMap:ze,bumpMap:$e,normalMap:we,displacementMap:m&&at,emissiveMap:Pe,normalMapObjectSpace:we&&v.normalMapType===_p,normalMapTangentSpace:we&&v.normalMapType===gp,metalnessMap:A,roughnessMap:S,anisotropy:k,anisotropyMap:he,clearcoat:K,clearcoatMap:qe,clearcoatNormalMap:ee,clearcoatRoughnessMap:pe,dispersion:Z,iridescence:q,iridescenceMap:Ce,iridescenceThicknessMap:Re,sheen:Se,sheenColorMap:me,sheenRoughnessMap:Ge,specularMap:De,specularColorMap:ot,specularIntensityMap:D,transmission:ae,transmissionMap:ue,thicknessMap:X,gradientMap:j,opaque:v.transparent===!1&&v.blending===Zt&&v.alphaToCoverage===!1,alphaMap:ce,alphaTest:fe,alphaHash:Xe,combine:v.combine,mapUv:Ve&&h(v.map.channel),aoMapUv:zt&&h(v.aoMap.channel),lightMapUv:ze&&h(v.lightMap.channel),bumpMapUv:$e&&h(v.bumpMap.channel),normalMapUv:we&&h(v.normalMap.channel),displacementMapUv:at&&h(v.displacementMap.channel),emissiveMapUv:Pe&&h(v.emissiveMap.channel),metalnessMapUv:A&&h(v.metalnessMap.channel),roughnessMapUv:S&&h(v.roughnessMap.channel),anisotropyMapUv:he&&h(v.anisotropyMap.channel),clearcoatMapUv:qe&&h(v.clearcoatMap.channel),clearcoatNormalMapUv:ee&&h(v.clearcoatNormalMap.channel),clearcoatRoughnessMapUv:pe&&h(v.clearcoatRoughnessMap.channel),iridescenceMapUv:Ce&&h(v.iridescenceMap.channel),iridescenceThicknessMapUv:Re&&h(v.iridescenceThicknessMap.channel),sheenColorMapUv:me&&h(v.sheenColorMap.channel),sheenRoughnessMapUv:Ge&&h(v.sheenRoughnessMap.channel),specularMapUv:De&&h(v.specularMap.channel),specularColorMapUv:ot&&h(v.specularColorMap.channel),specularIntensityMapUv:D&&h(v.specularIntensityMap.channel),transmissionMapUv:ue&&h(v.transmissionMap.channel),thicknessMapUv:X&&h(v.thicknessMap.channel),alphaMapUv:ce&&h(v.alphaMap.channel),vertexTangents:!!F.attributes.tangent&&(we||k),vertexColors:v.vertexColors,vertexAlphas:v.vertexColors===!0&&!!F.attributes.color&&F.attributes.color.itemSize===4,pointsUvs:O.isPoints===!0&&!!F.attributes.uv&&(Ve||ce),fog:!!B,useFog:v.fog===!0,fogExp2:!!B&&B.isFogExp2,flatShading:v.flatShading===!0,sizeAttenuation:v.sizeAttenuation===!0,logarithmicDepthBuffer:f,reverseDepthBuffer:d,skinning:O.isSkinnedMesh===!0,morphTargets:F.morphAttributes.position!==void 0,morphNormals:F.morphAttributes.normal!==void 0,morphColors:F.morphAttributes.color!==void 0,morphTargetsCount:ye,morphTextureStride:Le,numDirLights:M.directional.length,numPointLights:M.point.length,numSpotLights:M.spot.length,numSpotLightMaps:M.spotLightMap.length,numRectAreaLights:M.rectArea.length,numHemiLights:M.hemi.length,numDirLightShadows:M.directionalShadowMap.length,numPointLightShadows:M.pointShadowMap.length,numSpotLightShadows:M.spotShadowMap.length,numSpotLightShadowsWithMaps:M.numSpotLightShadowsWithMaps,numLightProbes:M.numLightProbes,numClippingPlanes:o.numPlanes,numClipIntersection:o.numIntersection,dithering:v.dithering,shadowMapEnabled:n.shadowMap.enabled&&G.length>0,shadowMapType:n.shadowMap.type,toneMapping:Lt,decodeVideoTexture:Ve&&v.map.isVideoTexture===!0&&Qe.getTransfer(v.map.colorSpace)===lt,premultipliedAlpha:v.premultipliedAlpha,doubleSided:v.side===jt,flipSided:v.side===Bt,useDepthPacking:v.depthPacking>=0,depthPacking:v.depthPacking||0,index0AttributeName:v.index0AttributeName,extensionClipCullDistance:mt&&v.extensions.clipCullDistance===!0&&i.has("WEBGL_clip_cull_distance"),extensionMultiDraw:(mt&&v.extensions.multiDraw===!0||ke)&&i.has("WEBGL_multi_draw"),rendererExtensionParallelShaderCompile:i.has("KHR_parallel_shader_compile"),customProgramCacheKey:v.customProgramCacheKey()};return Ke.vertexUv1s=l.has(1),Ke.vertexUv2s=l.has(2),Ke.vertexUv3s=l.has(3),l.clear(),Ke}function y(v){const M=[];if(v.shaderID?M.push(v.shaderID):(M.push(v.customVertexShaderID),M.push(v.customFragmentShaderID)),v.defines!==void 0)for(const G in v.defines)M.push(G),M.push(v.defines[G]);return v.isRawShaderMaterial===!1&&(x(M,v),b(M,v),M.push(n.outputColorSpace)),M.push(v.customProgramCacheKey),M.join()}function x(v,M){v.push(M.precision),v.push(M.outputColorSpace),v.push(M.envMapMode),v.push(M.envMapCubeUVHeight),v.push(M.mapUv),v.push(M.alphaMapUv),v.push(M.lightMapUv),v.push(M.aoMapUv),v.push(M.bumpMapUv),v.push(M.normalMapUv),v.push(M.displacementMapUv),v.push(M.emissiveMapUv),v.push(M.metalnessMapUv),v.push(M.roughnessMapUv),v.push(M.anisotropyMapUv),v.push(M.clearcoatMapUv),v.push(M.clearcoatNormalMapUv),v.push(M.clearcoatRoughnessMapUv),v.push(M.iridescenceMapUv),v.push(M.iridescenceThicknessMapUv),v.push(M.sheenColorMapUv),v.push(M.sheenRoughnessMapUv),v.push(M.specularMapUv),v.push(M.specularColorMapUv),v.push(M.specularIntensityMapUv),v.push(M.transmissionMapUv),v.push(M.thicknessMapUv),v.push(M.combine),v.push(M.fogExp2),v.push(M.sizeAttenuation),v.push(M.morphTargetsCount),v.push(M.morphAttributeCount),v.push(M.numDirLights),v.push(M.numPointLights),v.push(M.numSpotLights),v.push(M.numSpotLightMaps),v.push(M.numHemiLights),v.push(M.numRectAreaLights),v.push(M.numDirLightShadows),v.push(M.numPointLightShadows),v.push(M.numSpotLightShadows),v.push(M.numSpotLightShadowsWithMaps),v.push(M.numLightProbes),v.push(M.shadowMapType),v.push(M.toneMapping),v.push(M.numClippingPlanes),v.push(M.numClipIntersection),v.push(M.depthPacking)}function b(v,M){a.disableAll(),M.supportsVertexTextures&&a.enable(0),M.instancing&&a.enable(1),M.instancingColor&&a.enable(2),M.instancingMorph&&a.enable(3),M.matcap&&a.enable(4),M.envMap&&a.enable(5),M.normalMapObjectSpace&&a.enable(6),M.normalMapTangentSpace&&a.enable(7),M.clearcoat&&a.enable(8),M.iridescence&&a.enable(9),M.alphaTest&&a.enable(10),M.vertexColors&&a.enable(11),M.vertexAlphas&&a.enable(12),M.vertexUv1s&&a.enable(13),M.vertexUv2s&&a.enable(14),M.vertexUv3s&&a.enable(15),M.vertexTangents&&a.enable(16),M.anisotropy&&a.enable(17),M.alphaHash&&a.enable(18),M.batching&&a.enable(19),M.dispersion&&a.enable(20),M.batchingColor&&a.enable(21),v.push(a.mask),a.disableAll(),M.fog&&a.enable(0),M.useFog&&a.enable(1),M.flatShading&&a.enable(2),M.logarithmicDepthBuffer&&a.enable(3),M.reverseDepthBuffer&&a.enable(4),M.skinning&&a.enable(5),M.morphTargets&&a.enable(6),M.morphNormals&&a.enable(7),M.morphColors&&a.enable(8),M.premultipliedAlpha&&a.enable(9),M.shadowMapEnabled&&a.enable(10),M.doubleSided&&a.enable(11),M.flipSided&&a.enable(12),M.useDepthPacking&&a.enable(13),M.dithering&&a.enable(14),M.transmission&&a.enable(15),M.sheen&&a.enable(16),M.opaque&&a.enable(17),M.pointsUvs&&a.enable(18),M.decodeVideoTexture&&a.enable(19),M.alphaToCoverage&&a.enable(20),v.push(a.mask)}function C(v){const M=_[v.type];let G;if(M){const P=fn[M];G=$p.clone(P.uniforms)}else G=v.uniforms;return G}function w(v,M){let G;for(let P=0,O=u.length;P<O;P++){const B=u[P];if(B.cacheKey===M){G=B,++G.usedTimes;break}}return G===void 0&&(G=new ov(n,M,v,r),u.push(G)),G}function T(v){if(--v.usedTimes===0){const M=u.indexOf(v);u[M]=u[u.length-1],u.pop(),v.destroy()}}function R(v){c.remove(v)}function $(){c.dispose()}return{getParameters:p,getProgramCacheKey:y,getUniforms:C,acquireProgram:w,releaseProgram:T,releaseShaderCache:R,programs:u,dispose:$}}function fv(){let n=new WeakMap;function e(o){return n.has(o)}function t(o){let a=n.get(o);return a===void 0&&(a={},n.set(o,a)),a}function i(o){n.delete(o)}function s(o,a,c){n.get(o)[a]=c}function r(){n=new WeakMap}return{has:e,get:t,remove:i,update:s,dispose:r}}function dv(n,e){return n.groupOrder!==e.groupOrder?n.groupOrder-e.groupOrder:n.renderOrder!==e.renderOrder?n.renderOrder-e.renderOrder:n.material.id!==e.material.id?n.material.id-e.material.id:n.z!==e.z?n.z-e.z:n.id-e.id}function jl(n,e){return n.groupOrder!==e.groupOrder?n.groupOrder-e.groupOrder:n.renderOrder!==e.renderOrder?n.renderOrder-e.renderOrder:n.z!==e.z?e.z-n.z:n.id-e.id}function Zl(){const n=[];let e=0;const t=[],i=[],s=[];function r(){e=0,t.length=0,i.length=0,s.length=0}function o(f,d,m,g,_,h){let p=n[e];return p===void 0?(p={id:f.id,object:f,geometry:d,material:m,groupOrder:g,renderOrder:f.renderOrder,z:_,group:h},n[e]=p):(p.id=f.id,p.object=f,p.geometry=d,p.material=m,p.groupOrder=g,p.renderOrder=f.renderOrder,p.z=_,p.group=h),e++,p}function a(f,d,m,g,_,h){const p=o(f,d,m,g,_,h);m.transmission>0?i.push(p):m.transparent===!0?s.push(p):t.push(p)}function c(f,d,m,g,_,h){const p=o(f,d,m,g,_,h);m.transmission>0?i.unshift(p):m.transparent===!0?s.unshift(p):t.unshift(p)}function l(f,d){t.length>1&&t.sort(f||dv),i.length>1&&i.sort(d||jl),s.length>1&&s.sort(d||jl)}function u(){for(let f=e,d=n.length;f<d;f++){const m=n[f];if(m.id===null)break;m.id=null,m.object=null,m.geometry=null,m.material=null,m.group=null}}return{opaque:t,transmissive:i,transparent:s,init:r,push:a,unshift:c,finish:u,sort:l}}function hv(){let n=new WeakMap;function e(i,s){const r=n.get(i);let o;return r===void 0?(o=new Zl,n.set(i,[o])):s>=r.length?(o=new Zl,r.push(o)):o=r[s],o}function t(){n=new WeakMap}return{get:e,dispose:t}}function pv(){const n={};return{get:function(e){if(n[e.id]!==void 0)return n[e.id];let t;switch(e.type){case"DirectionalLight":t={direction:new z,color:new et};break;case"SpotLight":t={position:new z,direction:new z,color:new et,distance:0,coneCos:0,penumbraCos:0,decay:0};break;case"PointLight":t={position:new z,color:new et,distance:0,decay:0};break;case"HemisphereLight":t={direction:new z,skyColor:new et,groundColor:new et};break;case"RectAreaLight":t={color:new et,position:new z,halfWidth:new z,halfHeight:new z};break}return n[e.id]=t,t}}}function mv(){const n={};return{get:function(e){if(n[e.id]!==void 0)return n[e.id];let t;switch(e.type){case"DirectionalLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new rt};break;case"SpotLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new rt};break;case"PointLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new rt,shadowCameraNear:1,shadowCameraFar:1e3};break}return n[e.id]=t,t}}}let gv=0;function _v(n,e){return(e.castShadow?2:0)-(n.castShadow?2:0)+(e.map?1:0)-(n.map?1:0)}function vv(n){const e=new pv,t=mv(),i={version:0,hash:{directionalLength:-1,pointLength:-1,spotLength:-1,rectAreaLength:-1,hemiLength:-1,numDirectionalShadows:-1,numPointShadows:-1,numSpotShadows:-1,numSpotMaps:-1,numLightProbes:-1},ambient:[0,0,0],probe:[],directional:[],directionalShadow:[],directionalShadowMap:[],directionalShadowMatrix:[],spot:[],spotLightMap:[],spotShadow:[],spotShadowMap:[],spotLightMatrix:[],rectArea:[],rectAreaLTC1:null,rectAreaLTC2:null,point:[],pointShadow:[],pointShadowMap:[],pointShadowMatrix:[],hemi:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};for(let l=0;l<9;l++)i.probe.push(new z);const s=new z,r=new pt,o=new pt;function a(l){let u=0,f=0,d=0;for(let $=0;$<9;$++)i.probe[$].set(0,0,0);let m=0,g=0,_=0,h=0,p=0,y=0,x=0,b=0,C=0,w=0,T=0;l.sort(_v);for(let $=0,v=l.length;$<v;$++){const M=l[$],G=M.color,P=M.intensity,O=M.distance,B=M.shadow&&M.shadow.map?M.shadow.map.texture:null;if(M.isAmbientLight)u+=G.r*P,f+=G.g*P,d+=G.b*P;else if(M.isLightProbe){for(let F=0;F<9;F++)i.probe[F].addScaledVector(M.sh.coefficients[F],P);T++}else if(M.isDirectionalLight){const F=e.get(M);if(F.color.copy(M.color).multiplyScalar(M.intensity),M.castShadow){const W=M.shadow,N=t.get(M);N.shadowIntensity=W.intensity,N.shadowBias=W.bias,N.shadowNormalBias=W.normalBias,N.shadowRadius=W.radius,N.shadowMapSize=W.mapSize,i.directionalShadow[m]=N,i.directionalShadowMap[m]=B,i.directionalShadowMatrix[m]=M.shadow.matrix,y++}i.directional[m]=F,m++}else if(M.isSpotLight){const F=e.get(M);F.position.setFromMatrixPosition(M.matrixWorld),F.color.copy(G).multiplyScalar(P),F.distance=O,F.coneCos=Math.cos(M.angle),F.penumbraCos=Math.cos(M.angle*(1-M.penumbra)),F.decay=M.decay,i.spot[_]=F;const W=M.shadow;if(M.map&&(i.spotLightMap[C]=M.map,C++,W.updateMatrices(M),M.castShadow&&w++),i.spotLightMatrix[_]=W.matrix,M.castShadow){const N=t.get(M);N.shadowIntensity=W.intensity,N.shadowBias=W.bias,N.shadowNormalBias=W.normalBias,N.shadowRadius=W.radius,N.shadowMapSize=W.mapSize,i.spotShadow[_]=N,i.spotShadowMap[_]=B,b++}_++}else if(M.isRectAreaLight){const F=e.get(M);F.color.copy(G).multiplyScalar(P),F.halfWidth.set(M.width*.5,0,0),F.halfHeight.set(0,M.height*.5,0),i.rectArea[h]=F,h++}else if(M.isPointLight){const F=e.get(M);if(F.color.copy(M.color).multiplyScalar(M.intensity),F.distance=M.distance,F.decay=M.decay,M.castShadow){const W=M.shadow,N=t.get(M);N.shadowIntensity=W.intensity,N.shadowBias=W.bias,N.shadowNormalBias=W.normalBias,N.shadowRadius=W.radius,N.shadowMapSize=W.mapSize,N.shadowCameraNear=W.camera.near,N.shadowCameraFar=W.camera.far,i.pointShadow[g]=N,i.pointShadowMap[g]=B,i.pointShadowMatrix[g]=M.shadow.matrix,x++}i.point[g]=F,g++}else if(M.isHemisphereLight){const F=e.get(M);F.skyColor.copy(M.color).multiplyScalar(P),F.groundColor.copy(M.groundColor).multiplyScalar(P),i.hemi[p]=F,p++}}h>0&&(n.has("OES_texture_float_linear")===!0?(i.rectAreaLTC1=re.LTC_FLOAT_1,i.rectAreaLTC2=re.LTC_FLOAT_2):(i.rectAreaLTC1=re.LTC_HALF_1,i.rectAreaLTC2=re.LTC_HALF_2)),i.ambient[0]=u,i.ambient[1]=f,i.ambient[2]=d;const R=i.hash;(R.directionalLength!==m||R.pointLength!==g||R.spotLength!==_||R.rectAreaLength!==h||R.hemiLength!==p||R.numDirectionalShadows!==y||R.numPointShadows!==x||R.numSpotShadows!==b||R.numSpotMaps!==C||R.numLightProbes!==T)&&(i.directional.length=m,i.spot.length=_,i.rectArea.length=h,i.point.length=g,i.hemi.length=p,i.directionalShadow.length=y,i.directionalShadowMap.length=y,i.pointShadow.length=x,i.pointShadowMap.length=x,i.spotShadow.length=b,i.spotShadowMap.length=b,i.directionalShadowMatrix.length=y,i.pointShadowMatrix.length=x,i.spotLightMatrix.length=b+C-w,i.spotLightMap.length=C,i.numSpotLightShadowsWithMaps=w,i.numLightProbes=T,R.directionalLength=m,R.pointLength=g,R.spotLength=_,R.rectAreaLength=h,R.hemiLength=p,R.numDirectionalShadows=y,R.numPointShadows=x,R.numSpotShadows=b,R.numSpotMaps=C,R.numLightProbes=T,i.version=gv++)}function c(l,u){let f=0,d=0,m=0,g=0,_=0;const h=u.matrixWorldInverse;for(let p=0,y=l.length;p<y;p++){const x=l[p];if(x.isDirectionalLight){const b=i.directional[f];b.direction.setFromMatrixPosition(x.matrixWorld),s.setFromMatrixPosition(x.target.matrixWorld),b.direction.sub(s),b.direction.transformDirection(h),f++}else if(x.isSpotLight){const b=i.spot[m];b.position.setFromMatrixPosition(x.matrixWorld),b.position.applyMatrix4(h),b.direction.setFromMatrixPosition(x.matrixWorld),s.setFromMatrixPosition(x.target.matrixWorld),b.direction.sub(s),b.direction.transformDirection(h),m++}else if(x.isRectAreaLight){const b=i.rectArea[g];b.position.setFromMatrixPosition(x.matrixWorld),b.position.applyMatrix4(h),o.identity(),r.copy(x.matrixWorld),r.premultiply(h),o.extractRotation(r),b.halfWidth.set(x.width*.5,0,0),b.halfHeight.set(0,x.height*.5,0),b.halfWidth.applyMatrix4(o),b.halfHeight.applyMatrix4(o),g++}else if(x.isPointLight){const b=i.point[d];b.position.setFromMatrixPosition(x.matrixWorld),b.position.applyMatrix4(h),d++}else if(x.isHemisphereLight){const b=i.hemi[_];b.direction.setFromMatrixPosition(x.matrixWorld),b.direction.transformDirection(h),_++}}}return{setup:a,setupView:c,state:i}}function Jl(n){const e=new vv(n),t=[],i=[];function s(u){l.camera=u,t.length=0,i.length=0}function r(u){t.push(u)}function o(u){i.push(u)}function a(){e.setup(t)}function c(u){e.setupView(t,u)}const l={lightsArray:t,shadowsArray:i,camera:null,lights:e,transmissionRenderTarget:{}};return{init:s,state:l,setupLights:a,setupLightsView:c,pushLight:r,pushShadow:o}}function xv(n){let e=new WeakMap;function t(s,r=0){const o=e.get(s);let a;return o===void 0?(a=new Jl(n),e.set(s,[a])):r>=o.length?(a=new Jl(n),o.push(a)):a=o[r],a}function i(){e=new WeakMap}return{get:t,dispose:i}}class yv extends Ns{constructor(e){super(),this.isMeshDepthMaterial=!0,this.type="MeshDepthMaterial",this.depthPacking=pp,this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.wireframe=!1,this.wireframeLinewidth=1,this.setValues(e)}copy(e){return super.copy(e),this.depthPacking=e.depthPacking,this.map=e.map,this.alphaMap=e.alphaMap,this.displacementMap=e.displacementMap,this.displacementScale=e.displacementScale,this.displacementBias=e.displacementBias,this.wireframe=e.wireframe,this.wireframeLinewidth=e.wireframeLinewidth,this}}class Sv extends Ns{constructor(e){super(),this.isMeshDistanceMaterial=!0,this.type="MeshDistanceMaterial",this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.setValues(e)}copy(e){return super.copy(e),this.map=e.map,this.alphaMap=e.alphaMap,this.displacementMap=e.displacementMap,this.displacementScale=e.displacementScale,this.displacementBias=e.displacementBias,this}}const Mv=`void main() {
	gl_Position = vec4( position, 1.0 );
}`,Ev=`uniform sampler2D shadow_pass;
uniform vec2 resolution;
uniform float radius;
#include <packing>
void main() {
	const float samples = float( VSM_SAMPLES );
	float mean = 0.0;
	float squared_mean = 0.0;
	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );
	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;
	for ( float i = 0.0; i < samples; i ++ ) {
		float uvOffset = uvStart + i * uvStride;
		#ifdef HORIZONTAL_PASS
			vec2 distribution = unpackRGBATo2Half( texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution ) );
			mean += distribution.x;
			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;
		#else
			float depth = unpackRGBAToDepth( texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution ) );
			mean += depth;
			squared_mean += depth * depth;
		#endif
	}
	mean = mean / samples;
	squared_mean = squared_mean / samples;
	float std_dev = sqrt( squared_mean - mean * mean );
	gl_FragColor = pack2HalfToRGBA( vec2( mean, std_dev ) );
}`;function bv(n,e,t){let i=new Kf;const s=new rt,r=new rt,o=new ht,a=new yv({depthPacking:mp}),c=new Sv,l={},u=t.maxTextureSize,f={[Kn]:Bt,[Bt]:Kn,[jt]:jt},d=new jn({defines:{VSM_SAMPLES:8},uniforms:{shadow_pass:{value:null},resolution:{value:new rt},radius:{value:4}},vertexShader:Mv,fragmentShader:Ev}),m=d.clone();m.defines.HORIZONTAL_PASS=1;const g=new Dt;g.setAttribute("position",new dn(new Float32Array([-1,-1,.5,3,-1,.5,-1,3,.5]),3));const _=new xt(g,d),h=this;this.enabled=!1,this.autoUpdate=!0,this.needsUpdate=!1,this.type=bf;let p=this.type;this.render=function(w,T,R){if(h.enabled===!1||h.autoUpdate===!1&&h.needsUpdate===!1||w.length===0)return;const $=n.getRenderTarget(),v=n.getActiveCubeFace(),M=n.getActiveMipmapLevel(),G=n.state;G.setBlending(Xn),G.buffers.color.setClear(1,1,1,1),G.buffers.depth.setTest(!0),G.setScissorTest(!1);const P=p!==bn&&this.type===bn,O=p===bn&&this.type!==bn;for(let B=0,F=w.length;B<F;B++){const W=w[B],N=W.shadow;if(N===void 0){console.warn("THREE.WebGLShadowMap:",W,"has no shadow.");continue}if(N.autoUpdate===!1&&N.needsUpdate===!1)continue;s.copy(N.mapSize);const J=N.getFrameExtents();if(s.multiply(J),r.copy(N.mapSize),(s.x>u||s.y>u)&&(s.x>u&&(r.x=Math.floor(u/J.x),s.x=r.x*J.x,N.mapSize.x=r.x),s.y>u&&(r.y=Math.floor(u/J.y),s.y=r.y*J.y,N.mapSize.y=r.y)),N.map===null||P===!0||O===!0){const ne=this.type!==bn?{minFilter:Et,magFilter:Et}:{};N.map!==null&&N.map.dispose(),N.map=new _i(s.x,s.y,ne),N.map.texture.name=W.name+".shadowMap",N.camera.updateProjectionMatrix()}n.setRenderTarget(N.map),n.clear();const se=N.getViewportCount();for(let ne=0;ne<se;ne++){const ye=N.getViewport(ne);o.set(r.x*ye.x,r.y*ye.y,r.x*ye.z,r.y*ye.w),G.viewport(o),N.updateMatrices(W,ne),i=N.getFrustum(),b(T,R,N.camera,W,this.type)}N.isPointLightShadow!==!0&&this.type===bn&&y(N,R),N.needsUpdate=!1}p=this.type,h.needsUpdate=!1,n.setRenderTarget($,v,M)};function y(w,T){const R=e.update(_);d.defines.VSM_SAMPLES!==w.blurSamples&&(d.defines.VSM_SAMPLES=w.blurSamples,m.defines.VSM_SAMPLES=w.blurSamples,d.needsUpdate=!0,m.needsUpdate=!0),w.mapPass===null&&(w.mapPass=new _i(s.x,s.y)),d.uniforms.shadow_pass.value=w.map.texture,d.uniforms.resolution.value=w.mapSize,d.uniforms.radius.value=w.radius,n.setRenderTarget(w.mapPass),n.clear(),n.renderBufferDirect(T,null,R,d,_,null),m.uniforms.shadow_pass.value=w.mapPass.texture,m.uniforms.resolution.value=w.mapSize,m.uniforms.radius.value=w.radius,n.setRenderTarget(w.map),n.clear(),n.renderBufferDirect(T,null,R,m,_,null)}function x(w,T,R,$){let v=null;const M=R.isPointLight===!0?w.customDistanceMaterial:w.customDepthMaterial;if(M!==void 0)v=M;else if(v=R.isPointLight===!0?c:a,n.localClippingEnabled&&T.clipShadows===!0&&Array.isArray(T.clippingPlanes)&&T.clippingPlanes.length!==0||T.displacementMap&&T.displacementScale!==0||T.alphaMap&&T.alphaTest>0||T.map&&T.alphaTest>0){const G=v.uuid,P=T.uuid;let O=l[G];O===void 0&&(O={},l[G]=O);let B=O[P];B===void 0&&(B=v.clone(),O[P]=B,T.addEventListener("dispose",C)),v=B}if(v.visible=T.visible,v.wireframe=T.wireframe,$===bn?v.side=T.shadowSide!==null?T.shadowSide:T.side:v.side=T.shadowSide!==null?T.shadowSide:f[T.side],v.alphaMap=T.alphaMap,v.alphaTest=T.alphaTest,v.map=T.map,v.clipShadows=T.clipShadows,v.clippingPlanes=T.clippingPlanes,v.clipIntersection=T.clipIntersection,v.displacementMap=T.displacementMap,v.displacementScale=T.displacementScale,v.displacementBias=T.displacementBias,v.wireframeLinewidth=T.wireframeLinewidth,v.linewidth=T.linewidth,R.isPointLight===!0&&v.isMeshDistanceMaterial===!0){const G=n.properties.get(v);G.light=R}return v}function b(w,T,R,$,v){if(w.visible===!1)return;if(w.layers.test(T.layers)&&(w.isMesh||w.isLine||w.isPoints)&&(w.castShadow||w.receiveShadow&&v===bn)&&(!w.frustumCulled||i.intersectsObject(w))){w.modelViewMatrix.multiplyMatrices(R.matrixWorldInverse,w.matrixWorld);const P=e.update(w),O=w.material;if(Array.isArray(O)){const B=P.groups;for(let F=0,W=B.length;F<W;F++){const N=B[F],J=O[N.materialIndex];if(J&&J.visible){const se=x(w,J,$,v);w.onBeforeShadow(n,w,T,R,P,se,N),n.renderBufferDirect(R,null,P,se,w,N),w.onAfterShadow(n,w,T,R,P,se,N)}}}else if(O.visible){const B=x(w,O,$,v);w.onBeforeShadow(n,w,T,R,P,B,null),n.renderBufferDirect(R,null,P,B,w,null),w.onAfterShadow(n,w,T,R,P,B,null)}}const G=w.children;for(let P=0,O=G.length;P<O;P++)b(G[P],T,R,$,v)}function C(w){w.target.removeEventListener("dispose",C);for(const R in l){const $=l[R],v=w.target.uuid;v in $&&($[v].dispose(),delete $[v])}}}const Tv={[wa]:Ca,[Ra]:Da,[Ia]:La,[Xi]:Pa,[Ca]:wa,[Da]:Ra,[La]:Ia,[Pa]:Xi};function Av(n){function e(){let D=!1;const ue=new ht;let X=null;const j=new ht(0,0,0,0);return{setMask:function(ce){X!==ce&&!D&&(n.colorMask(ce,ce,ce,ce),X=ce)},setLocked:function(ce){D=ce},setClear:function(ce,fe,Xe,mt,Lt){Lt===!0&&(ce*=mt,fe*=mt,Xe*=mt),ue.set(ce,fe,Xe,mt),j.equals(ue)===!1&&(n.clearColor(ce,fe,Xe,mt),j.copy(ue))},reset:function(){D=!1,X=null,j.set(-1,0,0,0)}}}function t(){let D=!1,ue=!1,X=null,j=null,ce=null;return{setReversed:function(fe){ue=fe},setTest:function(fe){fe?_e(n.DEPTH_TEST):de(n.DEPTH_TEST)},setMask:function(fe){X!==fe&&!D&&(n.depthMask(fe),X=fe)},setFunc:function(fe){if(ue&&(fe=Tv[fe]),j!==fe){switch(fe){case wa:n.depthFunc(n.NEVER);break;case Ca:n.depthFunc(n.ALWAYS);break;case Ra:n.depthFunc(n.LESS);break;case Xi:n.depthFunc(n.LEQUAL);break;case Ia:n.depthFunc(n.EQUAL);break;case Pa:n.depthFunc(n.GEQUAL);break;case Da:n.depthFunc(n.GREATER);break;case La:n.depthFunc(n.NOTEQUAL);break;default:n.depthFunc(n.LEQUAL)}j=fe}},setLocked:function(fe){D=fe},setClear:function(fe){ce!==fe&&(n.clearDepth(fe),ce=fe)},reset:function(){D=!1,X=null,j=null,ce=null}}}function i(){let D=!1,ue=null,X=null,j=null,ce=null,fe=null,Xe=null,mt=null,Lt=null;return{setTest:function(Ke){D||(Ke?_e(n.STENCIL_TEST):de(n.STENCIL_TEST))},setMask:function(Ke){ue!==Ke&&!D&&(n.stencilMask(Ke),ue=Ke)},setFunc:function(Ke,Ut,_n){(X!==Ke||j!==Ut||ce!==_n)&&(n.stencilFunc(Ke,Ut,_n),X=Ke,j=Ut,ce=_n)},setOp:function(Ke,Ut,_n){(fe!==Ke||Xe!==Ut||mt!==_n)&&(n.stencilOp(Ke,Ut,_n),fe=Ke,Xe=Ut,mt=_n)},setLocked:function(Ke){D=Ke},setClear:function(Ke){Lt!==Ke&&(n.clearStencil(Ke),Lt=Ke)},reset:function(){D=!1,ue=null,X=null,j=null,ce=null,fe=null,Xe=null,mt=null,Lt=null}}}const s=new e,r=new t,o=new i,a=new WeakMap,c=new WeakMap;let l={},u={},f=new WeakMap,d=[],m=null,g=!1,_=null,h=null,p=null,y=null,x=null,b=null,C=null,w=new et(0,0,0),T=0,R=!1,$=null,v=null,M=null,G=null,P=null;const O=n.getParameter(n.MAX_COMBINED_TEXTURE_IMAGE_UNITS);let B=!1,F=0;const W=n.getParameter(n.VERSION);W.indexOf("WebGL")!==-1?(F=parseFloat(/^WebGL (\d)/.exec(W)[1]),B=F>=1):W.indexOf("OpenGL ES")!==-1&&(F=parseFloat(/^OpenGL ES (\d)/.exec(W)[1]),B=F>=2);let N=null,J={};const se=n.getParameter(n.SCISSOR_BOX),ne=n.getParameter(n.VIEWPORT),ye=new ht().fromArray(se),Le=new ht().fromArray(ne);function Y(D,ue,X,j){const ce=new Uint8Array(4),fe=n.createTexture();n.bindTexture(D,fe),n.texParameteri(D,n.TEXTURE_MIN_FILTER,n.NEAREST),n.texParameteri(D,n.TEXTURE_MAG_FILTER,n.NEAREST);for(let Xe=0;Xe<X;Xe++)D===n.TEXTURE_3D||D===n.TEXTURE_2D_ARRAY?n.texImage3D(ue,0,n.RGBA,1,1,j,0,n.RGBA,n.UNSIGNED_BYTE,ce):n.texImage2D(ue+Xe,0,n.RGBA,1,1,0,n.RGBA,n.UNSIGNED_BYTE,ce);return fe}const Q={};Q[n.TEXTURE_2D]=Y(n.TEXTURE_2D,n.TEXTURE_2D,1),Q[n.TEXTURE_CUBE_MAP]=Y(n.TEXTURE_CUBE_MAP,n.TEXTURE_CUBE_MAP_POSITIVE_X,6),Q[n.TEXTURE_2D_ARRAY]=Y(n.TEXTURE_2D_ARRAY,n.TEXTURE_2D_ARRAY,1,1),Q[n.TEXTURE_3D]=Y(n.TEXTURE_3D,n.TEXTURE_3D,1,1),s.setClear(0,0,0,1),r.setClear(1),o.setClear(0),_e(n.DEPTH_TEST),r.setFunc(Xi),ze(!1),$e(al),_e(n.CULL_FACE),I(Xn);function _e(D){l[D]!==!0&&(n.enable(D),l[D]=!0)}function de(D){l[D]!==!1&&(n.disable(D),l[D]=!1)}function Ie(D,ue){return u[D]!==ue?(n.bindFramebuffer(D,ue),u[D]=ue,D===n.DRAW_FRAMEBUFFER&&(u[n.FRAMEBUFFER]=ue),D===n.FRAMEBUFFER&&(u[n.DRAW_FRAMEBUFFER]=ue),!0):!1}function be(D,ue){let X=d,j=!1;if(D){X=f.get(ue),X===void 0&&(X=[],f.set(ue,X));const ce=D.textures;if(X.length!==ce.length||X[0]!==n.COLOR_ATTACHMENT0){for(let fe=0,Xe=ce.length;fe<Xe;fe++)X[fe]=n.COLOR_ATTACHMENT0+fe;X.length=ce.length,j=!0}}else X[0]!==n.BACK&&(X[0]=n.BACK,j=!0);j&&n.drawBuffers(X)}function ke(D){return m!==D?(n.useProgram(D),m=D,!0):!1}const Ve={[fi]:n.FUNC_ADD,[zh]:n.FUNC_SUBTRACT,[Gh]:n.FUNC_REVERSE_SUBTRACT};Ve[Vh]=n.MIN,Ve[Wh]=n.MAX;const We={[Xh]:n.ZERO,[Yh]:n.ONE,[$h]:n.SRC_COLOR,[Ta]:n.SRC_ALPHA,[Qh]:n.SRC_ALPHA_SATURATE,[Zh]:n.DST_COLOR,[Kh]:n.DST_ALPHA,[qh]:n.ONE_MINUS_SRC_COLOR,[Aa]:n.ONE_MINUS_SRC_ALPHA,[Jh]:n.ONE_MINUS_DST_COLOR,[jh]:n.ONE_MINUS_DST_ALPHA,[ep]:n.CONSTANT_COLOR,[tp]:n.ONE_MINUS_CONSTANT_COLOR,[np]:n.CONSTANT_ALPHA,[ip]:n.ONE_MINUS_CONSTANT_ALPHA};function I(D,ue,X,j,ce,fe,Xe,mt,Lt,Ke){if(D===Xn){g===!0&&(de(n.BLEND),g=!1);return}if(g===!1&&(_e(n.BLEND),g=!0),D!==Hh){if(D!==_||Ke!==R){if((h!==fi||x!==fi)&&(n.blendEquation(n.FUNC_ADD),h=fi,x=fi),Ke)switch(D){case Zt:n.blendFuncSeparate(n.ONE,n.ONE_MINUS_SRC_ALPHA,n.ONE,n.ONE_MINUS_SRC_ALPHA);break;case Br:n.blendFunc(n.ONE,n.ONE);break;case cl:n.blendFuncSeparate(n.ZERO,n.ONE_MINUS_SRC_COLOR,n.ZERO,n.ONE);break;case ll:n.blendFuncSeparate(n.ZERO,n.SRC_COLOR,n.ZERO,n.SRC_ALPHA);break;default:console.error("THREE.WebGLState: Invalid blending: ",D);break}else switch(D){case Zt:n.blendFuncSeparate(n.SRC_ALPHA,n.ONE_MINUS_SRC_ALPHA,n.ONE,n.ONE_MINUS_SRC_ALPHA);break;case Br:n.blendFunc(n.SRC_ALPHA,n.ONE);break;case cl:n.blendFuncSeparate(n.ZERO,n.ONE_MINUS_SRC_COLOR,n.ZERO,n.ONE);break;case ll:n.blendFunc(n.ZERO,n.SRC_COLOR);break;default:console.error("THREE.WebGLState: Invalid blending: ",D);break}p=null,y=null,b=null,C=null,w.set(0,0,0),T=0,_=D,R=Ke}return}ce=ce||ue,fe=fe||X,Xe=Xe||j,(ue!==h||ce!==x)&&(n.blendEquationSeparate(Ve[ue],Ve[ce]),h=ue,x=ce),(X!==p||j!==y||fe!==b||Xe!==C)&&(n.blendFuncSeparate(We[X],We[j],We[fe],We[Xe]),p=X,y=j,b=fe,C=Xe),(mt.equals(w)===!1||Lt!==T)&&(n.blendColor(mt.r,mt.g,mt.b,Lt),w.copy(mt),T=Lt),_=D,R=!1}function zt(D,ue){D.side===jt?de(n.CULL_FACE):_e(n.CULL_FACE);let X=D.side===Bt;ue&&(X=!X),ze(X),D.blending===Zt&&D.transparent===!1?I(Xn):I(D.blending,D.blendEquation,D.blendSrc,D.blendDst,D.blendEquationAlpha,D.blendSrcAlpha,D.blendDstAlpha,D.blendColor,D.blendAlpha,D.premultipliedAlpha),r.setFunc(D.depthFunc),r.setTest(D.depthTest),r.setMask(D.depthWrite),s.setMask(D.colorWrite);const j=D.stencilWrite;o.setTest(j),j&&(o.setMask(D.stencilWriteMask),o.setFunc(D.stencilFunc,D.stencilRef,D.stencilFuncMask),o.setOp(D.stencilFail,D.stencilZFail,D.stencilZPass)),at(D.polygonOffset,D.polygonOffsetFactor,D.polygonOffsetUnits),D.alphaToCoverage===!0?_e(n.SAMPLE_ALPHA_TO_COVERAGE):de(n.SAMPLE_ALPHA_TO_COVERAGE)}function ze(D){$!==D&&(D?n.frontFace(n.CW):n.frontFace(n.CCW),$=D)}function $e(D){D!==Fh?(_e(n.CULL_FACE),D!==v&&(D===al?n.cullFace(n.BACK):D===Bh?n.cullFace(n.FRONT):n.cullFace(n.FRONT_AND_BACK))):de(n.CULL_FACE),v=D}function we(D){D!==M&&(B&&n.lineWidth(D),M=D)}function at(D,ue,X){D?(_e(n.POLYGON_OFFSET_FILL),(G!==ue||P!==X)&&(n.polygonOffset(ue,X),G=ue,P=X)):de(n.POLYGON_OFFSET_FILL)}function Pe(D){D?_e(n.SCISSOR_TEST):de(n.SCISSOR_TEST)}function A(D){D===void 0&&(D=n.TEXTURE0+O-1),N!==D&&(n.activeTexture(D),N=D)}function S(D,ue,X){X===void 0&&(N===null?X=n.TEXTURE0+O-1:X=N);let j=J[X];j===void 0&&(j={type:void 0,texture:void 0},J[X]=j),(j.type!==D||j.texture!==ue)&&(N!==X&&(n.activeTexture(X),N=X),n.bindTexture(D,ue||Q[D]),j.type=D,j.texture=ue)}function k(){const D=J[N];D!==void 0&&D.type!==void 0&&(n.bindTexture(D.type,null),D.type=void 0,D.texture=void 0)}function K(){try{n.compressedTexImage2D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function Z(){try{n.compressedTexImage3D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function q(){try{n.texSubImage2D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function Se(){try{n.texSubImage3D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function ae(){try{n.compressedTexSubImage2D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function he(){try{n.compressedTexSubImage3D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function qe(){try{n.texStorage2D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function ee(){try{n.texStorage3D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function pe(){try{n.texImage2D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function Ce(){try{n.texImage3D.apply(n,arguments)}catch(D){console.error("THREE.WebGLState:",D)}}function Re(D){ye.equals(D)===!1&&(n.scissor(D.x,D.y,D.z,D.w),ye.copy(D))}function me(D){Le.equals(D)===!1&&(n.viewport(D.x,D.y,D.z,D.w),Le.copy(D))}function Ge(D,ue){let X=c.get(ue);X===void 0&&(X=new WeakMap,c.set(ue,X));let j=X.get(D);j===void 0&&(j=n.getUniformBlockIndex(ue,D.name),X.set(D,j))}function De(D,ue){const j=c.get(ue).get(D);a.get(ue)!==j&&(n.uniformBlockBinding(ue,j,D.__bindingPointIndex),a.set(ue,j))}function ot(){n.disable(n.BLEND),n.disable(n.CULL_FACE),n.disable(n.DEPTH_TEST),n.disable(n.POLYGON_OFFSET_FILL),n.disable(n.SCISSOR_TEST),n.disable(n.STENCIL_TEST),n.disable(n.SAMPLE_ALPHA_TO_COVERAGE),n.blendEquation(n.FUNC_ADD),n.blendFunc(n.ONE,n.ZERO),n.blendFuncSeparate(n.ONE,n.ZERO,n.ONE,n.ZERO),n.blendColor(0,0,0,0),n.colorMask(!0,!0,!0,!0),n.clearColor(0,0,0,0),n.depthMask(!0),n.depthFunc(n.LESS),n.clearDepth(1),n.stencilMask(4294967295),n.stencilFunc(n.ALWAYS,0,4294967295),n.stencilOp(n.KEEP,n.KEEP,n.KEEP),n.clearStencil(0),n.cullFace(n.BACK),n.frontFace(n.CCW),n.polygonOffset(0,0),n.activeTexture(n.TEXTURE0),n.bindFramebuffer(n.FRAMEBUFFER,null),n.bindFramebuffer(n.DRAW_FRAMEBUFFER,null),n.bindFramebuffer(n.READ_FRAMEBUFFER,null),n.useProgram(null),n.lineWidth(1),n.scissor(0,0,n.canvas.width,n.canvas.height),n.viewport(0,0,n.canvas.width,n.canvas.height),l={},N=null,J={},u={},f=new WeakMap,d=[],m=null,g=!1,_=null,h=null,p=null,y=null,x=null,b=null,C=null,w=new et(0,0,0),T=0,R=!1,$=null,v=null,M=null,G=null,P=null,ye.set(0,0,n.canvas.width,n.canvas.height),Le.set(0,0,n.canvas.width,n.canvas.height),s.reset(),r.reset(),o.reset()}return{buffers:{color:s,depth:r,stencil:o},enable:_e,disable:de,bindFramebuffer:Ie,drawBuffers:be,useProgram:ke,setBlending:I,setMaterial:zt,setFlipSided:ze,setCullFace:$e,setLineWidth:we,setPolygonOffset:at,setScissorTest:Pe,activeTexture:A,bindTexture:S,unbindTexture:k,compressedTexImage2D:K,compressedTexImage3D:Z,texImage2D:pe,texImage3D:Ce,updateUBOMapping:Ge,uniformBlockBinding:De,texStorage2D:qe,texStorage3D:ee,texSubImage2D:q,texSubImage3D:Se,compressedTexSubImage2D:ae,compressedTexSubImage3D:he,scissor:Re,viewport:me,reset:ot}}function Ql(n,e,t,i){const s=wv(i);switch(t){case If:return n*e;case Df:return n*e;case Lf:return n*e*2;case Uf:return n*e/s.components*s.byteLength;case Ac:return n*e/s.components*s.byteLength;case Nf:return n*e*2/s.components*s.byteLength;case wc:return n*e*2/s.components*s.byteLength;case Pf:return n*e*3/s.components*s.byteLength;case Ft:return n*e*4/s.components*s.byteLength;case Cc:return n*e*4/s.components*s.byteLength;case Er:case br:return Math.floor((n+3)/4)*Math.floor((e+3)/4)*8;case Tr:case Ar:return Math.floor((n+3)/4)*Math.floor((e+3)/4)*16;case ka:case za:return Math.max(n,16)*Math.max(e,8)/4;case Ba:case Ha:return Math.max(n,8)*Math.max(e,8)/2;case Ga:case Va:return Math.floor((n+3)/4)*Math.floor((e+3)/4)*8;case Wa:return Math.floor((n+3)/4)*Math.floor((e+3)/4)*16;case Xa:return Math.floor((n+3)/4)*Math.floor((e+3)/4)*16;case Ya:return Math.floor((n+4)/5)*Math.floor((e+3)/4)*16;case $a:return Math.floor((n+4)/5)*Math.floor((e+4)/5)*16;case qa:return Math.floor((n+5)/6)*Math.floor((e+4)/5)*16;case Ka:return Math.floor((n+5)/6)*Math.floor((e+5)/6)*16;case ja:return Math.floor((n+7)/8)*Math.floor((e+4)/5)*16;case Za:return Math.floor((n+7)/8)*Math.floor((e+5)/6)*16;case Ja:return Math.floor((n+7)/8)*Math.floor((e+7)/8)*16;case Qa:return Math.floor((n+9)/10)*Math.floor((e+4)/5)*16;case ec:return Math.floor((n+9)/10)*Math.floor((e+5)/6)*16;case tc:return Math.floor((n+9)/10)*Math.floor((e+7)/8)*16;case nc:return Math.floor((n+9)/10)*Math.floor((e+9)/10)*16;case ic:return Math.floor((n+11)/12)*Math.floor((e+9)/10)*16;case sc:return Math.floor((n+11)/12)*Math.floor((e+11)/12)*16;case wr:case rc:case oc:return Math.ceil(n/4)*Math.ceil(e/4)*16;case Of:case ac:return Math.ceil(n/4)*Math.ceil(e/4)*8;case cc:case lc:return Math.ceil(n/4)*Math.ceil(e/4)*16}throw new Error(`Unable to determine texture byte length for ${t} format.`)}function wv(n){switch(n){case Pn:case wf:return{byteLength:1,components:1};case Ss:case Cf:case Ps:return{byteLength:2,components:1};case bc:case Tc:return{byteLength:2,components:4};case gi:case Ec:case Cn:return{byteLength:4,components:1};case Rf:return{byteLength:4,components:3}}throw new Error(`Unknown texture type ${n}.`)}function Cv(n,e,t,i,s,r,o){const a=e.has("WEBGL_multisampled_render_to_texture")?e.get("WEBGL_multisampled_render_to_texture"):null,c=typeof navigator>"u"?!1:/OculusBrowser/g.test(navigator.userAgent),l=new rt,u=new WeakMap;let f;const d=new WeakMap;let m=!1;try{m=typeof OffscreenCanvas<"u"&&new OffscreenCanvas(1,1).getContext("2d")!==null}catch{}function g(A,S){return m?new OffscreenCanvas(A,S):Vr("canvas")}function _(A,S,k){let K=1;const Z=Pe(A);if((Z.width>k||Z.height>k)&&(K=k/Math.max(Z.width,Z.height)),K<1)if(typeof HTMLImageElement<"u"&&A instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&A instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&A instanceof ImageBitmap||typeof VideoFrame<"u"&&A instanceof VideoFrame){const q=Math.floor(K*Z.width),Se=Math.floor(K*Z.height);f===void 0&&(f=g(q,Se));const ae=S?g(q,Se):f;return ae.width=q,ae.height=Se,ae.getContext("2d").drawImage(A,0,0,q,Se),console.warn("THREE.WebGLRenderer: Texture has been resized from ("+Z.width+"x"+Z.height+") to ("+q+"x"+Se+")."),ae}else return"data"in A&&console.warn("THREE.WebGLRenderer: Image in DataTexture is too big ("+Z.width+"x"+Z.height+")."),A;return A}function h(A){return A.generateMipmaps&&A.minFilter!==Et&&A.minFilter!==Yt}function p(A){n.generateMipmap(A)}function y(A,S,k,K,Z=!1){if(A!==null){if(n[A]!==void 0)return n[A];console.warn("THREE.WebGLRenderer: Attempt to use non-existing WebGL internal format '"+A+"'")}let q=S;if(S===n.RED&&(k===n.FLOAT&&(q=n.R32F),k===n.HALF_FLOAT&&(q=n.R16F),k===n.UNSIGNED_BYTE&&(q=n.R8)),S===n.RED_INTEGER&&(k===n.UNSIGNED_BYTE&&(q=n.R8UI),k===n.UNSIGNED_SHORT&&(q=n.R16UI),k===n.UNSIGNED_INT&&(q=n.R32UI),k===n.BYTE&&(q=n.R8I),k===n.SHORT&&(q=n.R16I),k===n.INT&&(q=n.R32I)),S===n.RG&&(k===n.FLOAT&&(q=n.RG32F),k===n.HALF_FLOAT&&(q=n.RG16F),k===n.UNSIGNED_BYTE&&(q=n.RG8)),S===n.RG_INTEGER&&(k===n.UNSIGNED_BYTE&&(q=n.RG8UI),k===n.UNSIGNED_SHORT&&(q=n.RG16UI),k===n.UNSIGNED_INT&&(q=n.RG32UI),k===n.BYTE&&(q=n.RG8I),k===n.SHORT&&(q=n.RG16I),k===n.INT&&(q=n.RG32I)),S===n.RGB_INTEGER&&(k===n.UNSIGNED_BYTE&&(q=n.RGB8UI),k===n.UNSIGNED_SHORT&&(q=n.RGB16UI),k===n.UNSIGNED_INT&&(q=n.RGB32UI),k===n.BYTE&&(q=n.RGB8I),k===n.SHORT&&(q=n.RGB16I),k===n.INT&&(q=n.RGB32I)),S===n.RGBA_INTEGER&&(k===n.UNSIGNED_BYTE&&(q=n.RGBA8UI),k===n.UNSIGNED_SHORT&&(q=n.RGBA16UI),k===n.UNSIGNED_INT&&(q=n.RGBA32UI),k===n.BYTE&&(q=n.RGBA8I),k===n.SHORT&&(q=n.RGBA16I),k===n.INT&&(q=n.RGBA32I)),S===n.RGB&&k===n.UNSIGNED_INT_5_9_9_9_REV&&(q=n.RGB9_E5),S===n.RGBA){const Se=Z?kr:Qe.getTransfer(K);k===n.FLOAT&&(q=n.RGBA32F),k===n.HALF_FLOAT&&(q=n.RGBA16F),k===n.UNSIGNED_BYTE&&(q=Se===lt?n.SRGB8_ALPHA8:n.RGBA8),k===n.UNSIGNED_SHORT_4_4_4_4&&(q=n.RGBA4),k===n.UNSIGNED_SHORT_5_5_5_1&&(q=n.RGB5_A1)}return(q===n.R16F||q===n.R32F||q===n.RG16F||q===n.RG32F||q===n.RGBA16F||q===n.RGBA32F)&&e.get("EXT_color_buffer_float"),q}function x(A,S){let k;return A?S===null||S===gi||S===qi?k=n.DEPTH24_STENCIL8:S===Cn?k=n.DEPTH32F_STENCIL8:S===Ss&&(k=n.DEPTH24_STENCIL8,console.warn("DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.")):S===null||S===gi||S===qi?k=n.DEPTH_COMPONENT24:S===Cn?k=n.DEPTH_COMPONENT32F:S===Ss&&(k=n.DEPTH_COMPONENT16),k}function b(A,S){return h(A)===!0||A.isFramebufferTexture&&A.minFilter!==Et&&A.minFilter!==Yt?Math.log2(Math.max(S.width,S.height))+1:A.mipmaps!==void 0&&A.mipmaps.length>0?A.mipmaps.length:A.isCompressedTexture&&Array.isArray(A.image)?S.mipmaps.length:1}function C(A){const S=A.target;S.removeEventListener("dispose",C),T(S),S.isVideoTexture&&u.delete(S)}function w(A){const S=A.target;S.removeEventListener("dispose",w),$(S)}function T(A){const S=i.get(A);if(S.__webglInit===void 0)return;const k=A.source,K=d.get(k);if(K){const Z=K[S.__cacheKey];Z.usedTimes--,Z.usedTimes===0&&R(A),Object.keys(K).length===0&&d.delete(k)}i.remove(A)}function R(A){const S=i.get(A);n.deleteTexture(S.__webglTexture);const k=A.source,K=d.get(k);delete K[S.__cacheKey],o.memory.textures--}function $(A){const S=i.get(A);if(A.depthTexture&&A.depthTexture.dispose(),A.isWebGLCubeRenderTarget)for(let K=0;K<6;K++){if(Array.isArray(S.__webglFramebuffer[K]))for(let Z=0;Z<S.__webglFramebuffer[K].length;Z++)n.deleteFramebuffer(S.__webglFramebuffer[K][Z]);else n.deleteFramebuffer(S.__webglFramebuffer[K]);S.__webglDepthbuffer&&n.deleteRenderbuffer(S.__webglDepthbuffer[K])}else{if(Array.isArray(S.__webglFramebuffer))for(let K=0;K<S.__webglFramebuffer.length;K++)n.deleteFramebuffer(S.__webglFramebuffer[K]);else n.deleteFramebuffer(S.__webglFramebuffer);if(S.__webglDepthbuffer&&n.deleteRenderbuffer(S.__webglDepthbuffer),S.__webglMultisampledFramebuffer&&n.deleteFramebuffer(S.__webglMultisampledFramebuffer),S.__webglColorRenderbuffer)for(let K=0;K<S.__webglColorRenderbuffer.length;K++)S.__webglColorRenderbuffer[K]&&n.deleteRenderbuffer(S.__webglColorRenderbuffer[K]);S.__webglDepthRenderbuffer&&n.deleteRenderbuffer(S.__webglDepthRenderbuffer)}const k=A.textures;for(let K=0,Z=k.length;K<Z;K++){const q=i.get(k[K]);q.__webglTexture&&(n.deleteTexture(q.__webglTexture),o.memory.textures--),i.remove(k[K])}i.remove(A)}let v=0;function M(){v=0}function G(){const A=v;return A>=s.maxTextures&&console.warn("THREE.WebGLTextures: Trying to use "+A+" texture units while this GPU supports only "+s.maxTextures),v+=1,A}function P(A){const S=[];return S.push(A.wrapS),S.push(A.wrapT),S.push(A.wrapR||0),S.push(A.magFilter),S.push(A.minFilter),S.push(A.anisotropy),S.push(A.internalFormat),S.push(A.format),S.push(A.type),S.push(A.generateMipmaps),S.push(A.premultiplyAlpha),S.push(A.flipY),S.push(A.unpackAlignment),S.push(A.colorSpace),S.join()}function O(A,S){const k=i.get(A);if(A.isVideoTexture&&we(A),A.isRenderTargetTexture===!1&&A.version>0&&k.__version!==A.version){const K=A.image;if(K===null)console.warn("THREE.WebGLRenderer: Texture marked for update but no image data found.");else if(K.complete===!1)console.warn("THREE.WebGLRenderer: Texture marked for update but image is incomplete");else{Le(k,A,S);return}}t.bindTexture(n.TEXTURE_2D,k.__webglTexture,n.TEXTURE0+S)}function B(A,S){const k=i.get(A);if(A.version>0&&k.__version!==A.version){Le(k,A,S);return}t.bindTexture(n.TEXTURE_2D_ARRAY,k.__webglTexture,n.TEXTURE0+S)}function F(A,S){const k=i.get(A);if(A.version>0&&k.__version!==A.version){Le(k,A,S);return}t.bindTexture(n.TEXTURE_3D,k.__webglTexture,n.TEXTURE0+S)}function W(A,S){const k=i.get(A);if(A.version>0&&k.__version!==A.version){Y(k,A,S);return}t.bindTexture(n.TEXTURE_CUBE_MAP,k.__webglTexture,n.TEXTURE0+S)}const N={[Oa]:n.REPEAT,[wn]:n.CLAMP_TO_EDGE,[Fa]:n.MIRRORED_REPEAT},J={[Et]:n.NEAREST,[hp]:n.NEAREST_MIPMAP_NEAREST,[Xs]:n.NEAREST_MIPMAP_LINEAR,[Yt]:n.LINEAR,[Lo]:n.LINEAR_MIPMAP_NEAREST,[hi]:n.LINEAR_MIPMAP_LINEAR},se={[vp]:n.NEVER,[bp]:n.ALWAYS,[xp]:n.LESS,[Ff]:n.LEQUAL,[yp]:n.EQUAL,[Ep]:n.GEQUAL,[Sp]:n.GREATER,[Mp]:n.NOTEQUAL};function ne(A,S){if(S.type===Cn&&e.has("OES_texture_float_linear")===!1&&(S.magFilter===Yt||S.magFilter===Lo||S.magFilter===Xs||S.magFilter===hi||S.minFilter===Yt||S.minFilter===Lo||S.minFilter===Xs||S.minFilter===hi)&&console.warn("THREE.WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device."),n.texParameteri(A,n.TEXTURE_WRAP_S,N[S.wrapS]),n.texParameteri(A,n.TEXTURE_WRAP_T,N[S.wrapT]),(A===n.TEXTURE_3D||A===n.TEXTURE_2D_ARRAY)&&n.texParameteri(A,n.TEXTURE_WRAP_R,N[S.wrapR]),n.texParameteri(A,n.TEXTURE_MAG_FILTER,J[S.magFilter]),n.texParameteri(A,n.TEXTURE_MIN_FILTER,J[S.minFilter]),S.compareFunction&&(n.texParameteri(A,n.TEXTURE_COMPARE_MODE,n.COMPARE_REF_TO_TEXTURE),n.texParameteri(A,n.TEXTURE_COMPARE_FUNC,se[S.compareFunction])),e.has("EXT_texture_filter_anisotropic")===!0){if(S.magFilter===Et||S.minFilter!==Xs&&S.minFilter!==hi||S.type===Cn&&e.has("OES_texture_float_linear")===!1)return;if(S.anisotropy>1||i.get(S).__currentAnisotropy){const k=e.get("EXT_texture_filter_anisotropic");n.texParameterf(A,k.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(S.anisotropy,s.getMaxAnisotropy())),i.get(S).__currentAnisotropy=S.anisotropy}}}function ye(A,S){let k=!1;A.__webglInit===void 0&&(A.__webglInit=!0,S.addEventListener("dispose",C));const K=S.source;let Z=d.get(K);Z===void 0&&(Z={},d.set(K,Z));const q=P(S);if(q!==A.__cacheKey){Z[q]===void 0&&(Z[q]={texture:n.createTexture(),usedTimes:0},o.memory.textures++,k=!0),Z[q].usedTimes++;const Se=Z[A.__cacheKey];Se!==void 0&&(Z[A.__cacheKey].usedTimes--,Se.usedTimes===0&&R(S)),A.__cacheKey=q,A.__webglTexture=Z[q].texture}return k}function Le(A,S,k){let K=n.TEXTURE_2D;(S.isDataArrayTexture||S.isCompressedArrayTexture)&&(K=n.TEXTURE_2D_ARRAY),S.isData3DTexture&&(K=n.TEXTURE_3D);const Z=ye(A,S),q=S.source;t.bindTexture(K,A.__webglTexture,n.TEXTURE0+k);const Se=i.get(q);if(q.version!==Se.__version||Z===!0){t.activeTexture(n.TEXTURE0+k);const ae=Qe.getPrimaries(Qe.workingColorSpace),he=S.colorSpace===Hn?null:Qe.getPrimaries(S.colorSpace),qe=S.colorSpace===Hn||ae===he?n.NONE:n.BROWSER_DEFAULT_WEBGL;n.pixelStorei(n.UNPACK_FLIP_Y_WEBGL,S.flipY),n.pixelStorei(n.UNPACK_PREMULTIPLY_ALPHA_WEBGL,S.premultiplyAlpha),n.pixelStorei(n.UNPACK_ALIGNMENT,S.unpackAlignment),n.pixelStorei(n.UNPACK_COLORSPACE_CONVERSION_WEBGL,qe);let ee=_(S.image,!1,s.maxTextureSize);ee=at(S,ee);const pe=r.convert(S.format,S.colorSpace),Ce=r.convert(S.type);let Re=y(S.internalFormat,pe,Ce,S.colorSpace,S.isVideoTexture);ne(K,S);let me;const Ge=S.mipmaps,De=S.isVideoTexture!==!0,ot=Se.__version===void 0||Z===!0,D=q.dataReady,ue=b(S,ee);if(S.isDepthTexture)Re=x(S.format===Ki,S.type),ot&&(De?t.texStorage2D(n.TEXTURE_2D,1,Re,ee.width,ee.height):t.texImage2D(n.TEXTURE_2D,0,Re,ee.width,ee.height,0,pe,Ce,null));else if(S.isDataTexture)if(Ge.length>0){De&&ot&&t.texStorage2D(n.TEXTURE_2D,ue,Re,Ge[0].width,Ge[0].height);for(let X=0,j=Ge.length;X<j;X++)me=Ge[X],De?D&&t.texSubImage2D(n.TEXTURE_2D,X,0,0,me.width,me.height,pe,Ce,me.data):t.texImage2D(n.TEXTURE_2D,X,Re,me.width,me.height,0,pe,Ce,me.data);S.generateMipmaps=!1}else De?(ot&&t.texStorage2D(n.TEXTURE_2D,ue,Re,ee.width,ee.height),D&&t.texSubImage2D(n.TEXTURE_2D,0,0,0,ee.width,ee.height,pe,Ce,ee.data)):t.texImage2D(n.TEXTURE_2D,0,Re,ee.width,ee.height,0,pe,Ce,ee.data);else if(S.isCompressedTexture)if(S.isCompressedArrayTexture){De&&ot&&t.texStorage3D(n.TEXTURE_2D_ARRAY,ue,Re,Ge[0].width,Ge[0].height,ee.depth);for(let X=0,j=Ge.length;X<j;X++)if(me=Ge[X],S.format!==Ft)if(pe!==null)if(De){if(D)if(S.layerUpdates.size>0){const ce=Ql(me.width,me.height,S.format,S.type);for(const fe of S.layerUpdates){const Xe=me.data.subarray(fe*ce/me.data.BYTES_PER_ELEMENT,(fe+1)*ce/me.data.BYTES_PER_ELEMENT);t.compressedTexSubImage3D(n.TEXTURE_2D_ARRAY,X,0,0,fe,me.width,me.height,1,pe,Xe,0,0)}S.clearLayerUpdates()}else t.compressedTexSubImage3D(n.TEXTURE_2D_ARRAY,X,0,0,0,me.width,me.height,ee.depth,pe,me.data,0,0)}else t.compressedTexImage3D(n.TEXTURE_2D_ARRAY,X,Re,me.width,me.height,ee.depth,0,me.data,0,0);else console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()");else De?D&&t.texSubImage3D(n.TEXTURE_2D_ARRAY,X,0,0,0,me.width,me.height,ee.depth,pe,Ce,me.data):t.texImage3D(n.TEXTURE_2D_ARRAY,X,Re,me.width,me.height,ee.depth,0,pe,Ce,me.data)}else{De&&ot&&t.texStorage2D(n.TEXTURE_2D,ue,Re,Ge[0].width,Ge[0].height);for(let X=0,j=Ge.length;X<j;X++)me=Ge[X],S.format!==Ft?pe!==null?De?D&&t.compressedTexSubImage2D(n.TEXTURE_2D,X,0,0,me.width,me.height,pe,me.data):t.compressedTexImage2D(n.TEXTURE_2D,X,Re,me.width,me.height,0,me.data):console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()"):De?D&&t.texSubImage2D(n.TEXTURE_2D,X,0,0,me.width,me.height,pe,Ce,me.data):t.texImage2D(n.TEXTURE_2D,X,Re,me.width,me.height,0,pe,Ce,me.data)}else if(S.isDataArrayTexture)if(De){if(ot&&t.texStorage3D(n.TEXTURE_2D_ARRAY,ue,Re,ee.width,ee.height,ee.depth),D)if(S.layerUpdates.size>0){const X=Ql(ee.width,ee.height,S.format,S.type);for(const j of S.layerUpdates){const ce=ee.data.subarray(j*X/ee.data.BYTES_PER_ELEMENT,(j+1)*X/ee.data.BYTES_PER_ELEMENT);t.texSubImage3D(n.TEXTURE_2D_ARRAY,0,0,0,j,ee.width,ee.height,1,pe,Ce,ce)}S.clearLayerUpdates()}else t.texSubImage3D(n.TEXTURE_2D_ARRAY,0,0,0,0,ee.width,ee.height,ee.depth,pe,Ce,ee.data)}else t.texImage3D(n.TEXTURE_2D_ARRAY,0,Re,ee.width,ee.height,ee.depth,0,pe,Ce,ee.data);else if(S.isData3DTexture)De?(ot&&t.texStorage3D(n.TEXTURE_3D,ue,Re,ee.width,ee.height,ee.depth),D&&t.texSubImage3D(n.TEXTURE_3D,0,0,0,0,ee.width,ee.height,ee.depth,pe,Ce,ee.data)):t.texImage3D(n.TEXTURE_3D,0,Re,ee.width,ee.height,ee.depth,0,pe,Ce,ee.data);else if(S.isFramebufferTexture){if(ot)if(De)t.texStorage2D(n.TEXTURE_2D,ue,Re,ee.width,ee.height);else{let X=ee.width,j=ee.height;for(let ce=0;ce<ue;ce++)t.texImage2D(n.TEXTURE_2D,ce,Re,X,j,0,pe,Ce,null),X>>=1,j>>=1}}else if(Ge.length>0){if(De&&ot){const X=Pe(Ge[0]);t.texStorage2D(n.TEXTURE_2D,ue,Re,X.width,X.height)}for(let X=0,j=Ge.length;X<j;X++)me=Ge[X],De?D&&t.texSubImage2D(n.TEXTURE_2D,X,0,0,pe,Ce,me):t.texImage2D(n.TEXTURE_2D,X,Re,pe,Ce,me);S.generateMipmaps=!1}else if(De){if(ot){const X=Pe(ee);t.texStorage2D(n.TEXTURE_2D,ue,Re,X.width,X.height)}D&&t.texSubImage2D(n.TEXTURE_2D,0,0,0,pe,Ce,ee)}else t.texImage2D(n.TEXTURE_2D,0,Re,pe,Ce,ee);h(S)&&p(K),Se.__version=q.version,S.onUpdate&&S.onUpdate(S)}A.__version=S.version}function Y(A,S,k){if(S.image.length!==6)return;const K=ye(A,S),Z=S.source;t.bindTexture(n.TEXTURE_CUBE_MAP,A.__webglTexture,n.TEXTURE0+k);const q=i.get(Z);if(Z.version!==q.__version||K===!0){t.activeTexture(n.TEXTURE0+k);const Se=Qe.getPrimaries(Qe.workingColorSpace),ae=S.colorSpace===Hn?null:Qe.getPrimaries(S.colorSpace),he=S.colorSpace===Hn||Se===ae?n.NONE:n.BROWSER_DEFAULT_WEBGL;n.pixelStorei(n.UNPACK_FLIP_Y_WEBGL,S.flipY),n.pixelStorei(n.UNPACK_PREMULTIPLY_ALPHA_WEBGL,S.premultiplyAlpha),n.pixelStorei(n.UNPACK_ALIGNMENT,S.unpackAlignment),n.pixelStorei(n.UNPACK_COLORSPACE_CONVERSION_WEBGL,he);const qe=S.isCompressedTexture||S.image[0].isCompressedTexture,ee=S.image[0]&&S.image[0].isDataTexture,pe=[];for(let j=0;j<6;j++)!qe&&!ee?pe[j]=_(S.image[j],!0,s.maxCubemapSize):pe[j]=ee?S.image[j].image:S.image[j],pe[j]=at(S,pe[j]);const Ce=pe[0],Re=r.convert(S.format,S.colorSpace),me=r.convert(S.type),Ge=y(S.internalFormat,Re,me,S.colorSpace),De=S.isVideoTexture!==!0,ot=q.__version===void 0||K===!0,D=Z.dataReady;let ue=b(S,Ce);ne(n.TEXTURE_CUBE_MAP,S);let X;if(qe){De&&ot&&t.texStorage2D(n.TEXTURE_CUBE_MAP,ue,Ge,Ce.width,Ce.height);for(let j=0;j<6;j++){X=pe[j].mipmaps;for(let ce=0;ce<X.length;ce++){const fe=X[ce];S.format!==Ft?Re!==null?De?D&&t.compressedTexSubImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,ce,0,0,fe.width,fe.height,Re,fe.data):t.compressedTexImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,ce,Ge,fe.width,fe.height,0,fe.data):console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()"):De?D&&t.texSubImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,ce,0,0,fe.width,fe.height,Re,me,fe.data):t.texImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,ce,Ge,fe.width,fe.height,0,Re,me,fe.data)}}}else{if(X=S.mipmaps,De&&ot){X.length>0&&ue++;const j=Pe(pe[0]);t.texStorage2D(n.TEXTURE_CUBE_MAP,ue,Ge,j.width,j.height)}for(let j=0;j<6;j++)if(ee){De?D&&t.texSubImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,0,0,0,pe[j].width,pe[j].height,Re,me,pe[j].data):t.texImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,0,Ge,pe[j].width,pe[j].height,0,Re,me,pe[j].data);for(let ce=0;ce<X.length;ce++){const Xe=X[ce].image[j].image;De?D&&t.texSubImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,ce+1,0,0,Xe.width,Xe.height,Re,me,Xe.data):t.texImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,ce+1,Ge,Xe.width,Xe.height,0,Re,me,Xe.data)}}else{De?D&&t.texSubImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,0,0,0,Re,me,pe[j]):t.texImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,0,Ge,Re,me,pe[j]);for(let ce=0;ce<X.length;ce++){const fe=X[ce];De?D&&t.texSubImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,ce+1,0,0,Re,me,fe.image[j]):t.texImage2D(n.TEXTURE_CUBE_MAP_POSITIVE_X+j,ce+1,Ge,Re,me,fe.image[j])}}}h(S)&&p(n.TEXTURE_CUBE_MAP),q.__version=Z.version,S.onUpdate&&S.onUpdate(S)}A.__version=S.version}function Q(A,S,k,K,Z,q){const Se=r.convert(k.format,k.colorSpace),ae=r.convert(k.type),he=y(k.internalFormat,Se,ae,k.colorSpace);if(!i.get(S).__hasExternalTextures){const ee=Math.max(1,S.width>>q),pe=Math.max(1,S.height>>q);Z===n.TEXTURE_3D||Z===n.TEXTURE_2D_ARRAY?t.texImage3D(Z,q,he,ee,pe,S.depth,0,Se,ae,null):t.texImage2D(Z,q,he,ee,pe,0,Se,ae,null)}t.bindFramebuffer(n.FRAMEBUFFER,A),$e(S)?a.framebufferTexture2DMultisampleEXT(n.FRAMEBUFFER,K,Z,i.get(k).__webglTexture,0,ze(S)):(Z===n.TEXTURE_2D||Z>=n.TEXTURE_CUBE_MAP_POSITIVE_X&&Z<=n.TEXTURE_CUBE_MAP_NEGATIVE_Z)&&n.framebufferTexture2D(n.FRAMEBUFFER,K,Z,i.get(k).__webglTexture,q),t.bindFramebuffer(n.FRAMEBUFFER,null)}function _e(A,S,k){if(n.bindRenderbuffer(n.RENDERBUFFER,A),S.depthBuffer){const K=S.depthTexture,Z=K&&K.isDepthTexture?K.type:null,q=x(S.stencilBuffer,Z),Se=S.stencilBuffer?n.DEPTH_STENCIL_ATTACHMENT:n.DEPTH_ATTACHMENT,ae=ze(S);$e(S)?a.renderbufferStorageMultisampleEXT(n.RENDERBUFFER,ae,q,S.width,S.height):k?n.renderbufferStorageMultisample(n.RENDERBUFFER,ae,q,S.width,S.height):n.renderbufferStorage(n.RENDERBUFFER,q,S.width,S.height),n.framebufferRenderbuffer(n.FRAMEBUFFER,Se,n.RENDERBUFFER,A)}else{const K=S.textures;for(let Z=0;Z<K.length;Z++){const q=K[Z],Se=r.convert(q.format,q.colorSpace),ae=r.convert(q.type),he=y(q.internalFormat,Se,ae,q.colorSpace),qe=ze(S);k&&$e(S)===!1?n.renderbufferStorageMultisample(n.RENDERBUFFER,qe,he,S.width,S.height):$e(S)?a.renderbufferStorageMultisampleEXT(n.RENDERBUFFER,qe,he,S.width,S.height):n.renderbufferStorage(n.RENDERBUFFER,he,S.width,S.height)}}n.bindRenderbuffer(n.RENDERBUFFER,null)}function de(A,S){if(S&&S.isWebGLCubeRenderTarget)throw new Error("Depth Texture with cube render targets is not supported");if(t.bindFramebuffer(n.FRAMEBUFFER,A),!(S.depthTexture&&S.depthTexture.isDepthTexture))throw new Error("renderTarget.depthTexture must be an instance of THREE.DepthTexture");(!i.get(S.depthTexture).__webglTexture||S.depthTexture.image.width!==S.width||S.depthTexture.image.height!==S.height)&&(S.depthTexture.image.width=S.width,S.depthTexture.image.height=S.height,S.depthTexture.needsUpdate=!0),O(S.depthTexture,0);const K=i.get(S.depthTexture).__webglTexture,Z=ze(S);if(S.depthTexture.format===zi)$e(S)?a.framebufferTexture2DMultisampleEXT(n.FRAMEBUFFER,n.DEPTH_ATTACHMENT,n.TEXTURE_2D,K,0,Z):n.framebufferTexture2D(n.FRAMEBUFFER,n.DEPTH_ATTACHMENT,n.TEXTURE_2D,K,0);else if(S.depthTexture.format===Ki)$e(S)?a.framebufferTexture2DMultisampleEXT(n.FRAMEBUFFER,n.DEPTH_STENCIL_ATTACHMENT,n.TEXTURE_2D,K,0,Z):n.framebufferTexture2D(n.FRAMEBUFFER,n.DEPTH_STENCIL_ATTACHMENT,n.TEXTURE_2D,K,0);else throw new Error("Unknown depthTexture format")}function Ie(A){const S=i.get(A),k=A.isWebGLCubeRenderTarget===!0;if(S.__boundDepthTexture!==A.depthTexture){const K=A.depthTexture;if(S.__depthDisposeCallback&&S.__depthDisposeCallback(),K){const Z=()=>{delete S.__boundDepthTexture,delete S.__depthDisposeCallback,K.removeEventListener("dispose",Z)};K.addEventListener("dispose",Z),S.__depthDisposeCallback=Z}S.__boundDepthTexture=K}if(A.depthTexture&&!S.__autoAllocateDepthBuffer){if(k)throw new Error("target.depthTexture not supported in Cube render targets");de(S.__webglFramebuffer,A)}else if(k){S.__webglDepthbuffer=[];for(let K=0;K<6;K++)if(t.bindFramebuffer(n.FRAMEBUFFER,S.__webglFramebuffer[K]),S.__webglDepthbuffer[K]===void 0)S.__webglDepthbuffer[K]=n.createRenderbuffer(),_e(S.__webglDepthbuffer[K],A,!1);else{const Z=A.stencilBuffer?n.DEPTH_STENCIL_ATTACHMENT:n.DEPTH_ATTACHMENT,q=S.__webglDepthbuffer[K];n.bindRenderbuffer(n.RENDERBUFFER,q),n.framebufferRenderbuffer(n.FRAMEBUFFER,Z,n.RENDERBUFFER,q)}}else if(t.bindFramebuffer(n.FRAMEBUFFER,S.__webglFramebuffer),S.__webglDepthbuffer===void 0)S.__webglDepthbuffer=n.createRenderbuffer(),_e(S.__webglDepthbuffer,A,!1);else{const K=A.stencilBuffer?n.DEPTH_STENCIL_ATTACHMENT:n.DEPTH_ATTACHMENT,Z=S.__webglDepthbuffer;n.bindRenderbuffer(n.RENDERBUFFER,Z),n.framebufferRenderbuffer(n.FRAMEBUFFER,K,n.RENDERBUFFER,Z)}t.bindFramebuffer(n.FRAMEBUFFER,null)}function be(A,S,k){const K=i.get(A);S!==void 0&&Q(K.__webglFramebuffer,A,A.texture,n.COLOR_ATTACHMENT0,n.TEXTURE_2D,0),k!==void 0&&Ie(A)}function ke(A){const S=A.texture,k=i.get(A),K=i.get(S);A.addEventListener("dispose",w);const Z=A.textures,q=A.isWebGLCubeRenderTarget===!0,Se=Z.length>1;if(Se||(K.__webglTexture===void 0&&(K.__webglTexture=n.createTexture()),K.__version=S.version,o.memory.textures++),q){k.__webglFramebuffer=[];for(let ae=0;ae<6;ae++)if(S.mipmaps&&S.mipmaps.length>0){k.__webglFramebuffer[ae]=[];for(let he=0;he<S.mipmaps.length;he++)k.__webglFramebuffer[ae][he]=n.createFramebuffer()}else k.__webglFramebuffer[ae]=n.createFramebuffer()}else{if(S.mipmaps&&S.mipmaps.length>0){k.__webglFramebuffer=[];for(let ae=0;ae<S.mipmaps.length;ae++)k.__webglFramebuffer[ae]=n.createFramebuffer()}else k.__webglFramebuffer=n.createFramebuffer();if(Se)for(let ae=0,he=Z.length;ae<he;ae++){const qe=i.get(Z[ae]);qe.__webglTexture===void 0&&(qe.__webglTexture=n.createTexture(),o.memory.textures++)}if(A.samples>0&&$e(A)===!1){k.__webglMultisampledFramebuffer=n.createFramebuffer(),k.__webglColorRenderbuffer=[],t.bindFramebuffer(n.FRAMEBUFFER,k.__webglMultisampledFramebuffer);for(let ae=0;ae<Z.length;ae++){const he=Z[ae];k.__webglColorRenderbuffer[ae]=n.createRenderbuffer(),n.bindRenderbuffer(n.RENDERBUFFER,k.__webglColorRenderbuffer[ae]);const qe=r.convert(he.format,he.colorSpace),ee=r.convert(he.type),pe=y(he.internalFormat,qe,ee,he.colorSpace,A.isXRRenderTarget===!0),Ce=ze(A);n.renderbufferStorageMultisample(n.RENDERBUFFER,Ce,pe,A.width,A.height),n.framebufferRenderbuffer(n.FRAMEBUFFER,n.COLOR_ATTACHMENT0+ae,n.RENDERBUFFER,k.__webglColorRenderbuffer[ae])}n.bindRenderbuffer(n.RENDERBUFFER,null),A.depthBuffer&&(k.__webglDepthRenderbuffer=n.createRenderbuffer(),_e(k.__webglDepthRenderbuffer,A,!0)),t.bindFramebuffer(n.FRAMEBUFFER,null)}}if(q){t.bindTexture(n.TEXTURE_CUBE_MAP,K.__webglTexture),ne(n.TEXTURE_CUBE_MAP,S);for(let ae=0;ae<6;ae++)if(S.mipmaps&&S.mipmaps.length>0)for(let he=0;he<S.mipmaps.length;he++)Q(k.__webglFramebuffer[ae][he],A,S,n.COLOR_ATTACHMENT0,n.TEXTURE_CUBE_MAP_POSITIVE_X+ae,he);else Q(k.__webglFramebuffer[ae],A,S,n.COLOR_ATTACHMENT0,n.TEXTURE_CUBE_MAP_POSITIVE_X+ae,0);h(S)&&p(n.TEXTURE_CUBE_MAP),t.unbindTexture()}else if(Se){for(let ae=0,he=Z.length;ae<he;ae++){const qe=Z[ae],ee=i.get(qe);t.bindTexture(n.TEXTURE_2D,ee.__webglTexture),ne(n.TEXTURE_2D,qe),Q(k.__webglFramebuffer,A,qe,n.COLOR_ATTACHMENT0+ae,n.TEXTURE_2D,0),h(qe)&&p(n.TEXTURE_2D)}t.unbindTexture()}else{let ae=n.TEXTURE_2D;if((A.isWebGL3DRenderTarget||A.isWebGLArrayRenderTarget)&&(ae=A.isWebGL3DRenderTarget?n.TEXTURE_3D:n.TEXTURE_2D_ARRAY),t.bindTexture(ae,K.__webglTexture),ne(ae,S),S.mipmaps&&S.mipmaps.length>0)for(let he=0;he<S.mipmaps.length;he++)Q(k.__webglFramebuffer[he],A,S,n.COLOR_ATTACHMENT0,ae,he);else Q(k.__webglFramebuffer,A,S,n.COLOR_ATTACHMENT0,ae,0);h(S)&&p(ae),t.unbindTexture()}A.depthBuffer&&Ie(A)}function Ve(A){const S=A.textures;for(let k=0,K=S.length;k<K;k++){const Z=S[k];if(h(Z)){const q=A.isWebGLCubeRenderTarget?n.TEXTURE_CUBE_MAP:n.TEXTURE_2D,Se=i.get(Z).__webglTexture;t.bindTexture(q,Se),p(q),t.unbindTexture()}}}const We=[],I=[];function zt(A){if(A.samples>0){if($e(A)===!1){const S=A.textures,k=A.width,K=A.height;let Z=n.COLOR_BUFFER_BIT;const q=A.stencilBuffer?n.DEPTH_STENCIL_ATTACHMENT:n.DEPTH_ATTACHMENT,Se=i.get(A),ae=S.length>1;if(ae)for(let he=0;he<S.length;he++)t.bindFramebuffer(n.FRAMEBUFFER,Se.__webglMultisampledFramebuffer),n.framebufferRenderbuffer(n.FRAMEBUFFER,n.COLOR_ATTACHMENT0+he,n.RENDERBUFFER,null),t.bindFramebuffer(n.FRAMEBUFFER,Se.__webglFramebuffer),n.framebufferTexture2D(n.DRAW_FRAMEBUFFER,n.COLOR_ATTACHMENT0+he,n.TEXTURE_2D,null,0);t.bindFramebuffer(n.READ_FRAMEBUFFER,Se.__webglMultisampledFramebuffer),t.bindFramebuffer(n.DRAW_FRAMEBUFFER,Se.__webglFramebuffer);for(let he=0;he<S.length;he++){if(A.resolveDepthBuffer&&(A.depthBuffer&&(Z|=n.DEPTH_BUFFER_BIT),A.stencilBuffer&&A.resolveStencilBuffer&&(Z|=n.STENCIL_BUFFER_BIT)),ae){n.framebufferRenderbuffer(n.READ_FRAMEBUFFER,n.COLOR_ATTACHMENT0,n.RENDERBUFFER,Se.__webglColorRenderbuffer[he]);const qe=i.get(S[he]).__webglTexture;n.framebufferTexture2D(n.DRAW_FRAMEBUFFER,n.COLOR_ATTACHMENT0,n.TEXTURE_2D,qe,0)}n.blitFramebuffer(0,0,k,K,0,0,k,K,Z,n.NEAREST),c===!0&&(We.length=0,I.length=0,We.push(n.COLOR_ATTACHMENT0+he),A.depthBuffer&&A.resolveDepthBuffer===!1&&(We.push(q),I.push(q),n.invalidateFramebuffer(n.DRAW_FRAMEBUFFER,I)),n.invalidateFramebuffer(n.READ_FRAMEBUFFER,We))}if(t.bindFramebuffer(n.READ_FRAMEBUFFER,null),t.bindFramebuffer(n.DRAW_FRAMEBUFFER,null),ae)for(let he=0;he<S.length;he++){t.bindFramebuffer(n.FRAMEBUFFER,Se.__webglMultisampledFramebuffer),n.framebufferRenderbuffer(n.FRAMEBUFFER,n.COLOR_ATTACHMENT0+he,n.RENDERBUFFER,Se.__webglColorRenderbuffer[he]);const qe=i.get(S[he]).__webglTexture;t.bindFramebuffer(n.FRAMEBUFFER,Se.__webglFramebuffer),n.framebufferTexture2D(n.DRAW_FRAMEBUFFER,n.COLOR_ATTACHMENT0+he,n.TEXTURE_2D,qe,0)}t.bindFramebuffer(n.DRAW_FRAMEBUFFER,Se.__webglMultisampledFramebuffer)}else if(A.depthBuffer&&A.resolveDepthBuffer===!1&&c){const S=A.stencilBuffer?n.DEPTH_STENCIL_ATTACHMENT:n.DEPTH_ATTACHMENT;n.invalidateFramebuffer(n.DRAW_FRAMEBUFFER,[S])}}}function ze(A){return Math.min(s.maxSamples,A.samples)}function $e(A){const S=i.get(A);return A.samples>0&&e.has("WEBGL_multisampled_render_to_texture")===!0&&S.__useRenderToTexture!==!1}function we(A){const S=o.render.frame;u.get(A)!==S&&(u.set(A,S),A.update())}function at(A,S){const k=A.colorSpace,K=A.format,Z=A.type;return A.isCompressedTexture===!0||A.isVideoTexture===!0||k!==Qn&&k!==Hn&&(Qe.getTransfer(k)===lt?(K!==Ft||Z!==Pn)&&console.warn("THREE.WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType."):console.error("THREE.WebGLTextures: Unsupported texture color space:",k)),S}function Pe(A){return typeof HTMLImageElement<"u"&&A instanceof HTMLImageElement?(l.width=A.naturalWidth||A.width,l.height=A.naturalHeight||A.height):typeof VideoFrame<"u"&&A instanceof VideoFrame?(l.width=A.displayWidth,l.height=A.displayHeight):(l.width=A.width,l.height=A.height),l}this.allocateTextureUnit=G,this.resetTextureUnits=M,this.setTexture2D=O,this.setTexture2DArray=B,this.setTexture3D=F,this.setTextureCube=W,this.rebindTextures=be,this.setupRenderTarget=ke,this.updateRenderTargetMipmap=Ve,this.updateMultisampleRenderTarget=zt,this.setupDepthRenderbuffer=Ie,this.setupFrameBufferTexture=Q,this.useMultisampledRTT=$e}function Rv(n,e){function t(i,s=Hn){let r;const o=Qe.getTransfer(s);if(i===Pn)return n.UNSIGNED_BYTE;if(i===bc)return n.UNSIGNED_SHORT_4_4_4_4;if(i===Tc)return n.UNSIGNED_SHORT_5_5_5_1;if(i===Rf)return n.UNSIGNED_INT_5_9_9_9_REV;if(i===wf)return n.BYTE;if(i===Cf)return n.SHORT;if(i===Ss)return n.UNSIGNED_SHORT;if(i===Ec)return n.INT;if(i===gi)return n.UNSIGNED_INT;if(i===Cn)return n.FLOAT;if(i===Ps)return n.HALF_FLOAT;if(i===If)return n.ALPHA;if(i===Pf)return n.RGB;if(i===Ft)return n.RGBA;if(i===Df)return n.LUMINANCE;if(i===Lf)return n.LUMINANCE_ALPHA;if(i===zi)return n.DEPTH_COMPONENT;if(i===Ki)return n.DEPTH_STENCIL;if(i===Uf)return n.RED;if(i===Ac)return n.RED_INTEGER;if(i===Nf)return n.RG;if(i===wc)return n.RG_INTEGER;if(i===Cc)return n.RGBA_INTEGER;if(i===Er||i===br||i===Tr||i===Ar)if(o===lt)if(r=e.get("WEBGL_compressed_texture_s3tc_srgb"),r!==null){if(i===Er)return r.COMPRESSED_SRGB_S3TC_DXT1_EXT;if(i===br)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;if(i===Tr)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;if(i===Ar)return r.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT}else return null;else if(r=e.get("WEBGL_compressed_texture_s3tc"),r!==null){if(i===Er)return r.COMPRESSED_RGB_S3TC_DXT1_EXT;if(i===br)return r.COMPRESSED_RGBA_S3TC_DXT1_EXT;if(i===Tr)return r.COMPRESSED_RGBA_S3TC_DXT3_EXT;if(i===Ar)return r.COMPRESSED_RGBA_S3TC_DXT5_EXT}else return null;if(i===Ba||i===ka||i===Ha||i===za)if(r=e.get("WEBGL_compressed_texture_pvrtc"),r!==null){if(i===Ba)return r.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;if(i===ka)return r.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;if(i===Ha)return r.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;if(i===za)return r.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG}else return null;if(i===Ga||i===Va||i===Wa)if(r=e.get("WEBGL_compressed_texture_etc"),r!==null){if(i===Ga||i===Va)return o===lt?r.COMPRESSED_SRGB8_ETC2:r.COMPRESSED_RGB8_ETC2;if(i===Wa)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:r.COMPRESSED_RGBA8_ETC2_EAC}else return null;if(i===Xa||i===Ya||i===$a||i===qa||i===Ka||i===ja||i===Za||i===Ja||i===Qa||i===ec||i===tc||i===nc||i===ic||i===sc)if(r=e.get("WEBGL_compressed_texture_astc"),r!==null){if(i===Xa)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:r.COMPRESSED_RGBA_ASTC_4x4_KHR;if(i===Ya)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR:r.COMPRESSED_RGBA_ASTC_5x4_KHR;if(i===$a)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR:r.COMPRESSED_RGBA_ASTC_5x5_KHR;if(i===qa)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR:r.COMPRESSED_RGBA_ASTC_6x5_KHR;if(i===Ka)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR:r.COMPRESSED_RGBA_ASTC_6x6_KHR;if(i===ja)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR:r.COMPRESSED_RGBA_ASTC_8x5_KHR;if(i===Za)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR:r.COMPRESSED_RGBA_ASTC_8x6_KHR;if(i===Ja)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR:r.COMPRESSED_RGBA_ASTC_8x8_KHR;if(i===Qa)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR:r.COMPRESSED_RGBA_ASTC_10x5_KHR;if(i===ec)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR:r.COMPRESSED_RGBA_ASTC_10x6_KHR;if(i===tc)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR:r.COMPRESSED_RGBA_ASTC_10x8_KHR;if(i===nc)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR:r.COMPRESSED_RGBA_ASTC_10x10_KHR;if(i===ic)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR:r.COMPRESSED_RGBA_ASTC_12x10_KHR;if(i===sc)return o===lt?r.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR:r.COMPRESSED_RGBA_ASTC_12x12_KHR}else return null;if(i===wr||i===rc||i===oc)if(r=e.get("EXT_texture_compression_bptc"),r!==null){if(i===wr)return o===lt?r.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:r.COMPRESSED_RGBA_BPTC_UNORM_EXT;if(i===rc)return r.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;if(i===oc)return r.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT}else return null;if(i===Of||i===ac||i===cc||i===lc)if(r=e.get("EXT_texture_compression_rgtc"),r!==null){if(i===wr)return r.COMPRESSED_RED_RGTC1_EXT;if(i===ac)return r.COMPRESSED_SIGNED_RED_RGTC1_EXT;if(i===cc)return r.COMPRESSED_RED_GREEN_RGTC2_EXT;if(i===lc)return r.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT}else return null;return i===qi?n.UNSIGNED_INT_24_8:n[i]!==void 0?n[i]:null}return{convert:t}}class Iv extends rn{constructor(e=[]){super(),this.isArrayCamera=!0,this.cameras=e}}class Vn extends kt{constructor(){super(),this.isGroup=!0,this.type="Group"}}const Pv={type:"move"};class la{constructor(){this._targetRay=null,this._grip=null,this._hand=null}getHandSpace(){return this._hand===null&&(this._hand=new Vn,this._hand.matrixAutoUpdate=!1,this._hand.visible=!1,this._hand.joints={},this._hand.inputState={pinching:!1}),this._hand}getTargetRaySpace(){return this._targetRay===null&&(this._targetRay=new Vn,this._targetRay.matrixAutoUpdate=!1,this._targetRay.visible=!1,this._targetRay.hasLinearVelocity=!1,this._targetRay.linearVelocity=new z,this._targetRay.hasAngularVelocity=!1,this._targetRay.angularVelocity=new z),this._targetRay}getGripSpace(){return this._grip===null&&(this._grip=new Vn,this._grip.matrixAutoUpdate=!1,this._grip.visible=!1,this._grip.hasLinearVelocity=!1,this._grip.linearVelocity=new z,this._grip.hasAngularVelocity=!1,this._grip.angularVelocity=new z),this._grip}dispatchEvent(e){return this._targetRay!==null&&this._targetRay.dispatchEvent(e),this._grip!==null&&this._grip.dispatchEvent(e),this._hand!==null&&this._hand.dispatchEvent(e),this}connect(e){if(e&&e.hand){const t=this._hand;if(t)for(const i of e.hand.values())this._getHandJoint(t,i)}return this.dispatchEvent({type:"connected",data:e}),this}disconnect(e){return this.dispatchEvent({type:"disconnected",data:e}),this._targetRay!==null&&(this._targetRay.visible=!1),this._grip!==null&&(this._grip.visible=!1),this._hand!==null&&(this._hand.visible=!1),this}update(e,t,i){let s=null,r=null,o=null;const a=this._targetRay,c=this._grip,l=this._hand;if(e&&t.session.visibilityState!=="visible-blurred"){if(l&&e.hand){o=!0;for(const _ of e.hand.values()){const h=t.getJointPose(_,i),p=this._getHandJoint(l,_);h!==null&&(p.matrix.fromArray(h.transform.matrix),p.matrix.decompose(p.position,p.rotation,p.scale),p.matrixWorldNeedsUpdate=!0,p.jointRadius=h.radius),p.visible=h!==null}const u=l.joints["index-finger-tip"],f=l.joints["thumb-tip"],d=u.position.distanceTo(f.position),m=.02,g=.005;l.inputState.pinching&&d>m+g?(l.inputState.pinching=!1,this.dispatchEvent({type:"pinchend",handedness:e.handedness,target:this})):!l.inputState.pinching&&d<=m-g&&(l.inputState.pinching=!0,this.dispatchEvent({type:"pinchstart",handedness:e.handedness,target:this}))}else c!==null&&e.gripSpace&&(r=t.getPose(e.gripSpace,i),r!==null&&(c.matrix.fromArray(r.transform.matrix),c.matrix.decompose(c.position,c.rotation,c.scale),c.matrixWorldNeedsUpdate=!0,r.linearVelocity?(c.hasLinearVelocity=!0,c.linearVelocity.copy(r.linearVelocity)):c.hasLinearVelocity=!1,r.angularVelocity?(c.hasAngularVelocity=!0,c.angularVelocity.copy(r.angularVelocity)):c.hasAngularVelocity=!1));a!==null&&(s=t.getPose(e.targetRaySpace,i),s===null&&r!==null&&(s=r),s!==null&&(a.matrix.fromArray(s.transform.matrix),a.matrix.decompose(a.position,a.rotation,a.scale),a.matrixWorldNeedsUpdate=!0,s.linearVelocity?(a.hasLinearVelocity=!0,a.linearVelocity.copy(s.linearVelocity)):a.hasLinearVelocity=!1,s.angularVelocity?(a.hasAngularVelocity=!0,a.angularVelocity.copy(s.angularVelocity)):a.hasAngularVelocity=!1,this.dispatchEvent(Pv)))}return a!==null&&(a.visible=s!==null),c!==null&&(c.visible=r!==null),l!==null&&(l.visible=o!==null),this}_getHandJoint(e,t){if(e.joints[t.jointName]===void 0){const i=new Vn;i.matrixAutoUpdate=!1,i.visible=!1,e.joints[t.jointName]=i,e.add(i)}return e.joints[t.jointName]}}const Dv=`
void main() {

	gl_Position = vec4( position, 1.0 );

}`,Lv=`
uniform sampler2DArray depthColor;
uniform float depthWidth;
uniform float depthHeight;

void main() {

	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );

	if ( coord.x >= 1.0 ) {

		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;

	} else {

		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;

	}

}`;class Uv{constructor(){this.texture=null,this.mesh=null,this.depthNear=0,this.depthFar=0}init(e,t,i){if(this.texture===null){const s=new Pt,r=e.properties.get(s);r.__webglTexture=t.texture,(t.depthNear!=i.depthNear||t.depthFar!=i.depthFar)&&(this.depthNear=t.depthNear,this.depthFar=t.depthFar),this.texture=s}}getMesh(e){if(this.texture!==null&&this.mesh===null){const t=e.cameras[0].viewport,i=new jn({vertexShader:Dv,fragmentShader:Lv,uniforms:{depthColor:{value:this.texture},depthWidth:{value:t.z},depthHeight:{value:t.w}}});this.mesh=new xt(new Fs(20,20),i)}return this.mesh}reset(){this.texture=null,this.mesh=null}getDepthTexture(){return this.texture}}class Nv extends ts{constructor(e,t){super();const i=this;let s=null,r=1,o=null,a="local-floor",c=1,l=null,u=null,f=null,d=null,m=null,g=null;const _=new Uv,h=t.getContextAttributes();let p=null,y=null;const x=[],b=[],C=new rt;let w=null;const T=new rn;T.layers.enable(1),T.viewport=new ht;const R=new rn;R.layers.enable(2),R.viewport=new ht;const $=[T,R],v=new Iv;v.layers.enable(1),v.layers.enable(2);let M=null,G=null;this.cameraAutoUpdate=!0,this.enabled=!1,this.isPresenting=!1,this.getController=function(Y){let Q=x[Y];return Q===void 0&&(Q=new la,x[Y]=Q),Q.getTargetRaySpace()},this.getControllerGrip=function(Y){let Q=x[Y];return Q===void 0&&(Q=new la,x[Y]=Q),Q.getGripSpace()},this.getHand=function(Y){let Q=x[Y];return Q===void 0&&(Q=new la,x[Y]=Q),Q.getHandSpace()};function P(Y){const Q=b.indexOf(Y.inputSource);if(Q===-1)return;const _e=x[Q];_e!==void 0&&(_e.update(Y.inputSource,Y.frame,l||o),_e.dispatchEvent({type:Y.type,data:Y.inputSource}))}function O(){s.removeEventListener("select",P),s.removeEventListener("selectstart",P),s.removeEventListener("selectend",P),s.removeEventListener("squeeze",P),s.removeEventListener("squeezestart",P),s.removeEventListener("squeezeend",P),s.removeEventListener("end",O),s.removeEventListener("inputsourceschange",B);for(let Y=0;Y<x.length;Y++){const Q=b[Y];Q!==null&&(b[Y]=null,x[Y].disconnect(Q))}M=null,G=null,_.reset(),e.setRenderTarget(p),m=null,d=null,f=null,s=null,y=null,Le.stop(),i.isPresenting=!1,e.setPixelRatio(w),e.setSize(C.width,C.height,!1),i.dispatchEvent({type:"sessionend"})}this.setFramebufferScaleFactor=function(Y){r=Y,i.isPresenting===!0&&console.warn("THREE.WebXRManager: Cannot change framebuffer scale while presenting.")},this.setReferenceSpaceType=function(Y){a=Y,i.isPresenting===!0&&console.warn("THREE.WebXRManager: Cannot change reference space type while presenting.")},this.getReferenceSpace=function(){return l||o},this.setReferenceSpace=function(Y){l=Y},this.getBaseLayer=function(){return d!==null?d:m},this.getBinding=function(){return f},this.getFrame=function(){return g},this.getSession=function(){return s},this.setSession=async function(Y){if(s=Y,s!==null){if(p=e.getRenderTarget(),s.addEventListener("select",P),s.addEventListener("selectstart",P),s.addEventListener("selectend",P),s.addEventListener("squeeze",P),s.addEventListener("squeezestart",P),s.addEventListener("squeezeend",P),s.addEventListener("end",O),s.addEventListener("inputsourceschange",B),h.xrCompatible!==!0&&await t.makeXRCompatible(),w=e.getPixelRatio(),e.getSize(C),s.renderState.layers===void 0){const Q={antialias:h.antialias,alpha:!0,depth:h.depth,stencil:h.stencil,framebufferScaleFactor:r};m=new XRWebGLLayer(s,t,Q),s.updateRenderState({baseLayer:m}),e.setPixelRatio(1),e.setSize(m.framebufferWidth,m.framebufferHeight,!1),y=new _i(m.framebufferWidth,m.framebufferHeight,{format:Ft,type:Pn,colorSpace:e.outputColorSpace,stencilBuffer:h.stencil})}else{let Q=null,_e=null,de=null;h.depth&&(de=h.stencil?t.DEPTH24_STENCIL8:t.DEPTH_COMPONENT24,Q=h.stencil?Ki:zi,_e=h.stencil?qi:gi);const Ie={colorFormat:t.RGBA8,depthFormat:de,scaleFactor:r};f=new XRWebGLBinding(s,t),d=f.createProjectionLayer(Ie),s.updateRenderState({layers:[d]}),e.setPixelRatio(1),e.setSize(d.textureWidth,d.textureHeight,!1),y=new _i(d.textureWidth,d.textureHeight,{format:Ft,type:Pn,depthTexture:new Jf(d.textureWidth,d.textureHeight,_e,void 0,void 0,void 0,void 0,void 0,void 0,Q),stencilBuffer:h.stencil,colorSpace:e.outputColorSpace,samples:h.antialias?4:0,resolveDepthBuffer:d.ignoreDepthValues===!1})}y.isXRRenderTarget=!0,this.setFoveation(c),l=null,o=await s.requestReferenceSpace(a),Le.setContext(s),Le.start(),i.isPresenting=!0,i.dispatchEvent({type:"sessionstart"})}},this.getEnvironmentBlendMode=function(){if(s!==null)return s.environmentBlendMode},this.getDepthTexture=function(){return _.getDepthTexture()};function B(Y){for(let Q=0;Q<Y.removed.length;Q++){const _e=Y.removed[Q],de=b.indexOf(_e);de>=0&&(b[de]=null,x[de].disconnect(_e))}for(let Q=0;Q<Y.added.length;Q++){const _e=Y.added[Q];let de=b.indexOf(_e);if(de===-1){for(let be=0;be<x.length;be++)if(be>=b.length){b.push(_e),de=be;break}else if(b[be]===null){b[be]=_e,de=be;break}if(de===-1)break}const Ie=x[de];Ie&&Ie.connect(_e)}}const F=new z,W=new z;function N(Y,Q,_e){F.setFromMatrixPosition(Q.matrixWorld),W.setFromMatrixPosition(_e.matrixWorld);const de=F.distanceTo(W),Ie=Q.projectionMatrix.elements,be=_e.projectionMatrix.elements,ke=Ie[14]/(Ie[10]-1),Ve=Ie[14]/(Ie[10]+1),We=(Ie[9]+1)/Ie[5],I=(Ie[9]-1)/Ie[5],zt=(Ie[8]-1)/Ie[0],ze=(be[8]+1)/be[0],$e=ke*zt,we=ke*ze,at=de/(-zt+ze),Pe=at*-zt;if(Q.matrixWorld.decompose(Y.position,Y.quaternion,Y.scale),Y.translateX(Pe),Y.translateZ(at),Y.matrixWorld.compose(Y.position,Y.quaternion,Y.scale),Y.matrixWorldInverse.copy(Y.matrixWorld).invert(),Ie[10]===-1)Y.projectionMatrix.copy(Q.projectionMatrix),Y.projectionMatrixInverse.copy(Q.projectionMatrixInverse);else{const A=ke+at,S=Ve+at,k=$e-Pe,K=we+(de-Pe),Z=We*Ve/S*A,q=I*Ve/S*A;Y.projectionMatrix.makePerspective(k,K,Z,q,A,S),Y.projectionMatrixInverse.copy(Y.projectionMatrix).invert()}}function J(Y,Q){Q===null?Y.matrixWorld.copy(Y.matrix):Y.matrixWorld.multiplyMatrices(Q.matrixWorld,Y.matrix),Y.matrixWorldInverse.copy(Y.matrixWorld).invert()}this.updateCamera=function(Y){if(s===null)return;let Q=Y.near,_e=Y.far;_.texture!==null&&(_.depthNear>0&&(Q=_.depthNear),_.depthFar>0&&(_e=_.depthFar)),v.near=R.near=T.near=Q,v.far=R.far=T.far=_e,(M!==v.near||G!==v.far)&&(s.updateRenderState({depthNear:v.near,depthFar:v.far}),M=v.near,G=v.far);const de=Y.parent,Ie=v.cameras;J(v,de);for(let be=0;be<Ie.length;be++)J(Ie[be],de);Ie.length===2?N(v,T,R):v.projectionMatrix.copy(T.projectionMatrix),se(Y,v,de)};function se(Y,Q,_e){_e===null?Y.matrix.copy(Q.matrixWorld):(Y.matrix.copy(_e.matrixWorld),Y.matrix.invert(),Y.matrix.multiply(Q.matrixWorld)),Y.matrix.decompose(Y.position,Y.quaternion,Y.scale),Y.updateMatrixWorld(!0),Y.projectionMatrix.copy(Q.projectionMatrix),Y.projectionMatrixInverse.copy(Q.projectionMatrixInverse),Y.isPerspectiveCamera&&(Y.fov=uc*2*Math.atan(1/Y.projectionMatrix.elements[5]),Y.zoom=1)}this.getCamera=function(){return v},this.getFoveation=function(){if(!(d===null&&m===null))return c},this.setFoveation=function(Y){c=Y,d!==null&&(d.fixedFoveation=Y),m!==null&&m.fixedFoveation!==void 0&&(m.fixedFoveation=Y)},this.hasDepthSensing=function(){return _.texture!==null},this.getDepthSensingMesh=function(){return _.getMesh(v)};let ne=null;function ye(Y,Q){if(u=Q.getViewerPose(l||o),g=Q,u!==null){const _e=u.views;m!==null&&(e.setRenderTargetFramebuffer(y,m.framebuffer),e.setRenderTarget(y));let de=!1;_e.length!==v.cameras.length&&(v.cameras.length=0,de=!0);for(let be=0;be<_e.length;be++){const ke=_e[be];let Ve=null;if(m!==null)Ve=m.getViewport(ke);else{const I=f.getViewSubImage(d,ke);Ve=I.viewport,be===0&&(e.setRenderTargetTextures(y,I.colorTexture,d.ignoreDepthValues?void 0:I.depthStencilTexture),e.setRenderTarget(y))}let We=$[be];We===void 0&&(We=new rn,We.layers.enable(be),We.viewport=new ht,$[be]=We),We.matrix.fromArray(ke.transform.matrix),We.matrix.decompose(We.position,We.quaternion,We.scale),We.projectionMatrix.fromArray(ke.projectionMatrix),We.projectionMatrixInverse.copy(We.projectionMatrix).invert(),We.viewport.set(Ve.x,Ve.y,Ve.width,Ve.height),be===0&&(v.matrix.copy(We.matrix),v.matrix.decompose(v.position,v.quaternion,v.scale)),de===!0&&v.cameras.push(We)}const Ie=s.enabledFeatures;if(Ie&&Ie.includes("depth-sensing")){const be=f.getDepthInformation(_e[0]);be&&be.isValid&&be.texture&&_.init(e,be,s.renderState)}}for(let _e=0;_e<x.length;_e++){const de=b[_e],Ie=x[_e];de!==null&&Ie!==void 0&&Ie.update(de,Q,l||o)}ne&&ne(Y,Q),Q.detectedPlanes&&i.dispatchEvent({type:"planesdetected",data:Q}),g=null}const Le=new jf;Le.setAnimationLoop(ye),this.setAnimationLoop=function(Y){ne=Y},this.dispose=function(){}}}const ci=new Dn,Ov=new pt;function Fv(n,e){function t(h,p){h.matrixAutoUpdate===!0&&h.updateMatrix(),p.value.copy(h.matrix)}function i(h,p){p.color.getRGB(h.fogColor.value,Yf(n)),p.isFog?(h.fogNear.value=p.near,h.fogFar.value=p.far):p.isFogExp2&&(h.fogDensity.value=p.density)}function s(h,p,y,x,b){p.isMeshBasicMaterial||p.isMeshLambertMaterial?r(h,p):p.isMeshToonMaterial?(r(h,p),f(h,p)):p.isMeshPhongMaterial?(r(h,p),u(h,p)):p.isMeshStandardMaterial?(r(h,p),d(h,p),p.isMeshPhysicalMaterial&&m(h,p,b)):p.isMeshMatcapMaterial?(r(h,p),g(h,p)):p.isMeshDepthMaterial?r(h,p):p.isMeshDistanceMaterial?(r(h,p),_(h,p)):p.isMeshNormalMaterial?r(h,p):p.isLineBasicMaterial?(o(h,p),p.isLineDashedMaterial&&a(h,p)):p.isPointsMaterial?c(h,p,y,x):p.isSpriteMaterial?l(h,p):p.isShadowMaterial?(h.color.value.copy(p.color),h.opacity.value=p.opacity):p.isShaderMaterial&&(p.uniformsNeedUpdate=!1)}function r(h,p){h.opacity.value=p.opacity,p.color&&h.diffuse.value.copy(p.color),p.emissive&&h.emissive.value.copy(p.emissive).multiplyScalar(p.emissiveIntensity),p.map&&(h.map.value=p.map,t(p.map,h.mapTransform)),p.alphaMap&&(h.alphaMap.value=p.alphaMap,t(p.alphaMap,h.alphaMapTransform)),p.bumpMap&&(h.bumpMap.value=p.bumpMap,t(p.bumpMap,h.bumpMapTransform),h.bumpScale.value=p.bumpScale,p.side===Bt&&(h.bumpScale.value*=-1)),p.normalMap&&(h.normalMap.value=p.normalMap,t(p.normalMap,h.normalMapTransform),h.normalScale.value.copy(p.normalScale),p.side===Bt&&h.normalScale.value.negate()),p.displacementMap&&(h.displacementMap.value=p.displacementMap,t(p.displacementMap,h.displacementMapTransform),h.displacementScale.value=p.displacementScale,h.displacementBias.value=p.displacementBias),p.emissiveMap&&(h.emissiveMap.value=p.emissiveMap,t(p.emissiveMap,h.emissiveMapTransform)),p.specularMap&&(h.specularMap.value=p.specularMap,t(p.specularMap,h.specularMapTransform)),p.alphaTest>0&&(h.alphaTest.value=p.alphaTest);const y=e.get(p),x=y.envMap,b=y.envMapRotation;x&&(h.envMap.value=x,ci.copy(b),ci.x*=-1,ci.y*=-1,ci.z*=-1,x.isCubeTexture&&x.isRenderTargetTexture===!1&&(ci.y*=-1,ci.z*=-1),h.envMapRotation.value.setFromMatrix4(Ov.makeRotationFromEuler(ci)),h.flipEnvMap.value=x.isCubeTexture&&x.isRenderTargetTexture===!1?-1:1,h.reflectivity.value=p.reflectivity,h.ior.value=p.ior,h.refractionRatio.value=p.refractionRatio),p.lightMap&&(h.lightMap.value=p.lightMap,h.lightMapIntensity.value=p.lightMapIntensity,t(p.lightMap,h.lightMapTransform)),p.aoMap&&(h.aoMap.value=p.aoMap,h.aoMapIntensity.value=p.aoMapIntensity,t(p.aoMap,h.aoMapTransform))}function o(h,p){h.diffuse.value.copy(p.color),h.opacity.value=p.opacity,p.map&&(h.map.value=p.map,t(p.map,h.mapTransform))}function a(h,p){h.dashSize.value=p.dashSize,h.totalSize.value=p.dashSize+p.gapSize,h.scale.value=p.scale}function c(h,p,y,x){h.diffuse.value.copy(p.color),h.opacity.value=p.opacity,h.size.value=p.size*y,h.scale.value=x*.5,p.map&&(h.map.value=p.map,t(p.map,h.uvTransform)),p.alphaMap&&(h.alphaMap.value=p.alphaMap,t(p.alphaMap,h.alphaMapTransform)),p.alphaTest>0&&(h.alphaTest.value=p.alphaTest)}function l(h,p){h.diffuse.value.copy(p.color),h.opacity.value=p.opacity,h.rotation.value=p.rotation,p.map&&(h.map.value=p.map,t(p.map,h.mapTransform)),p.alphaMap&&(h.alphaMap.value=p.alphaMap,t(p.alphaMap,h.alphaMapTransform)),p.alphaTest>0&&(h.alphaTest.value=p.alphaTest)}function u(h,p){h.specular.value.copy(p.specular),h.shininess.value=Math.max(p.shininess,1e-4)}function f(h,p){p.gradientMap&&(h.gradientMap.value=p.gradientMap)}function d(h,p){h.metalness.value=p.metalness,p.metalnessMap&&(h.metalnessMap.value=p.metalnessMap,t(p.metalnessMap,h.metalnessMapTransform)),h.roughness.value=p.roughness,p.roughnessMap&&(h.roughnessMap.value=p.roughnessMap,t(p.roughnessMap,h.roughnessMapTransform)),p.envMap&&(h.envMapIntensity.value=p.envMapIntensity)}function m(h,p,y){h.ior.value=p.ior,p.sheen>0&&(h.sheenColor.value.copy(p.sheenColor).multiplyScalar(p.sheen),h.sheenRoughness.value=p.sheenRoughness,p.sheenColorMap&&(h.sheenColorMap.value=p.sheenColorMap,t(p.sheenColorMap,h.sheenColorMapTransform)),p.sheenRoughnessMap&&(h.sheenRoughnessMap.value=p.sheenRoughnessMap,t(p.sheenRoughnessMap,h.sheenRoughnessMapTransform))),p.clearcoat>0&&(h.clearcoat.value=p.clearcoat,h.clearcoatRoughness.value=p.clearcoatRoughness,p.clearcoatMap&&(h.clearcoatMap.value=p.clearcoatMap,t(p.clearcoatMap,h.clearcoatMapTransform)),p.clearcoatRoughnessMap&&(h.clearcoatRoughnessMap.value=p.clearcoatRoughnessMap,t(p.clearcoatRoughnessMap,h.clearcoatRoughnessMapTransform)),p.clearcoatNormalMap&&(h.clearcoatNormalMap.value=p.clearcoatNormalMap,t(p.clearcoatNormalMap,h.clearcoatNormalMapTransform),h.clearcoatNormalScale.value.copy(p.clearcoatNormalScale),p.side===Bt&&h.clearcoatNormalScale.value.negate())),p.dispersion>0&&(h.dispersion.value=p.dispersion),p.iridescence>0&&(h.iridescence.value=p.iridescence,h.iridescenceIOR.value=p.iridescenceIOR,h.iridescenceThicknessMinimum.value=p.iridescenceThicknessRange[0],h.iridescenceThicknessMaximum.value=p.iridescenceThicknessRange[1],p.iridescenceMap&&(h.iridescenceMap.value=p.iridescenceMap,t(p.iridescenceMap,h.iridescenceMapTransform)),p.iridescenceThicknessMap&&(h.iridescenceThicknessMap.value=p.iridescenceThicknessMap,t(p.iridescenceThicknessMap,h.iridescenceThicknessMapTransform))),p.transmission>0&&(h.transmission.value=p.transmission,h.transmissionSamplerMap.value=y.texture,h.transmissionSamplerSize.value.set(y.width,y.height),p.transmissionMap&&(h.transmissionMap.value=p.transmissionMap,t(p.transmissionMap,h.transmissionMapTransform)),h.thickness.value=p.thickness,p.thicknessMap&&(h.thicknessMap.value=p.thicknessMap,t(p.thicknessMap,h.thicknessMapTransform)),h.attenuationDistance.value=p.attenuationDistance,h.attenuationColor.value.copy(p.attenuationColor)),p.anisotropy>0&&(h.anisotropyVector.value.set(p.anisotropy*Math.cos(p.anisotropyRotation),p.anisotropy*Math.sin(p.anisotropyRotation)),p.anisotropyMap&&(h.anisotropyMap.value=p.anisotropyMap,t(p.anisotropyMap,h.anisotropyMapTransform))),h.specularIntensity.value=p.specularIntensity,h.specularColor.value.copy(p.specularColor),p.specularColorMap&&(h.specularColorMap.value=p.specularColorMap,t(p.specularColorMap,h.specularColorMapTransform)),p.specularIntensityMap&&(h.specularIntensityMap.value=p.specularIntensityMap,t(p.specularIntensityMap,h.specularIntensityMapTransform))}function g(h,p){p.matcap&&(h.matcap.value=p.matcap)}function _(h,p){const y=e.get(p).light;h.referencePosition.value.setFromMatrixPosition(y.matrixWorld),h.nearDistance.value=y.shadow.camera.near,h.farDistance.value=y.shadow.camera.far}return{refreshFogUniforms:i,refreshMaterialUniforms:s}}function Bv(n,e,t,i){let s={},r={},o=[];const a=n.getParameter(n.MAX_UNIFORM_BUFFER_BINDINGS);function c(y,x){const b=x.program;i.uniformBlockBinding(y,b)}function l(y,x){let b=s[y.id];b===void 0&&(g(y),b=u(y),s[y.id]=b,y.addEventListener("dispose",h));const C=x.program;i.updateUBOMapping(y,C);const w=e.render.frame;r[y.id]!==w&&(d(y),r[y.id]=w)}function u(y){const x=f();y.__bindingPointIndex=x;const b=n.createBuffer(),C=y.__size,w=y.usage;return n.bindBuffer(n.UNIFORM_BUFFER,b),n.bufferData(n.UNIFORM_BUFFER,C,w),n.bindBuffer(n.UNIFORM_BUFFER,null),n.bindBufferBase(n.UNIFORM_BUFFER,x,b),b}function f(){for(let y=0;y<a;y++)if(o.indexOf(y)===-1)return o.push(y),y;return console.error("THREE.WebGLRenderer: Maximum number of simultaneously usable uniforms groups reached."),0}function d(y){const x=s[y.id],b=y.uniforms,C=y.__cache;n.bindBuffer(n.UNIFORM_BUFFER,x);for(let w=0,T=b.length;w<T;w++){const R=Array.isArray(b[w])?b[w]:[b[w]];for(let $=0,v=R.length;$<v;$++){const M=R[$];if(m(M,w,$,C)===!0){const G=M.__offset,P=Array.isArray(M.value)?M.value:[M.value];let O=0;for(let B=0;B<P.length;B++){const F=P[B],W=_(F);typeof F=="number"||typeof F=="boolean"?(M.__data[0]=F,n.bufferSubData(n.UNIFORM_BUFFER,G+O,M.__data)):F.isMatrix3?(M.__data[0]=F.elements[0],M.__data[1]=F.elements[1],M.__data[2]=F.elements[2],M.__data[3]=0,M.__data[4]=F.elements[3],M.__data[5]=F.elements[4],M.__data[6]=F.elements[5],M.__data[7]=0,M.__data[8]=F.elements[6],M.__data[9]=F.elements[7],M.__data[10]=F.elements[8],M.__data[11]=0):(F.toArray(M.__data,O),O+=W.storage/Float32Array.BYTES_PER_ELEMENT)}n.bufferSubData(n.UNIFORM_BUFFER,G,M.__data)}}}n.bindBuffer(n.UNIFORM_BUFFER,null)}function m(y,x,b,C){const w=y.value,T=x+"_"+b;if(C[T]===void 0)return typeof w=="number"||typeof w=="boolean"?C[T]=w:C[T]=w.clone(),!0;{const R=C[T];if(typeof w=="number"||typeof w=="boolean"){if(R!==w)return C[T]=w,!0}else if(R.equals(w)===!1)return R.copy(w),!0}return!1}function g(y){const x=y.uniforms;let b=0;const C=16;for(let T=0,R=x.length;T<R;T++){const $=Array.isArray(x[T])?x[T]:[x[T]];for(let v=0,M=$.length;v<M;v++){const G=$[v],P=Array.isArray(G.value)?G.value:[G.value];for(let O=0,B=P.length;O<B;O++){const F=P[O],W=_(F),N=b%C,J=N%W.boundary,se=N+J;b+=J,se!==0&&C-se<W.storage&&(b+=C-se),G.__data=new Float32Array(W.storage/Float32Array.BYTES_PER_ELEMENT),G.__offset=b,b+=W.storage}}}const w=b%C;return w>0&&(b+=C-w),y.__size=b,y.__cache={},this}function _(y){const x={boundary:0,storage:0};return typeof y=="number"||typeof y=="boolean"?(x.boundary=4,x.storage=4):y.isVector2?(x.boundary=8,x.storage=8):y.isVector3||y.isColor?(x.boundary=16,x.storage=12):y.isVector4?(x.boundary=16,x.storage=16):y.isMatrix3?(x.boundary=48,x.storage=48):y.isMatrix4?(x.boundary=64,x.storage=64):y.isTexture?console.warn("THREE.WebGLRenderer: Texture samplers can not be part of an uniforms group."):console.warn("THREE.WebGLRenderer: Unsupported uniform value type.",y),x}function h(y){const x=y.target;x.removeEventListener("dispose",h);const b=o.indexOf(x.__bindingPointIndex);o.splice(b,1),n.deleteBuffer(s[x.id]),delete s[x.id],delete r[x.id]}function p(){for(const y in s)n.deleteBuffer(s[y]);o=[],s={},r={}}return{bind:c,update:l,dispose:p}}class kv{constructor(e={}){const{canvas:t=Ap(),context:i=null,depth:s=!0,stencil:r=!1,alpha:o=!1,antialias:a=!1,premultipliedAlpha:c=!0,preserveDrawingBuffer:l=!1,powerPreference:u="default",failIfMajorPerformanceCaveat:f=!1}=e;this.isWebGLRenderer=!0;let d;if(i!==null){if(typeof WebGLRenderingContext<"u"&&i instanceof WebGLRenderingContext)throw new Error("THREE.WebGLRenderer: WebGL 1 is not supported since r163.");d=i.getContextAttributes().alpha}else d=o;const m=new Uint32Array(4),g=new Int32Array(4);let _=null,h=null;const p=[],y=[];this.domElement=t,this.debug={checkShaderErrors:!0,onShaderError:null},this.autoClear=!0,this.autoClearColor=!0,this.autoClearDepth=!0,this.autoClearStencil=!0,this.sortObjects=!0,this.clippingPlanes=[],this.localClippingEnabled=!1,this._outputColorSpace=un,this.toneMapping=Yn,this.toneMappingExposure=1;const x=this;let b=!1,C=0,w=0,T=null,R=-1,$=null;const v=new ht,M=new ht;let G=null;const P=new et(0);let O=0,B=t.width,F=t.height,W=1,N=null,J=null;const se=new ht(0,0,B,F),ne=new ht(0,0,B,F);let ye=!1;const Le=new Kf;let Y=!1,Q=!1;const _e=new pt,de=new pt,Ie=new z,be=new ht,ke={background:null,fog:null,environment:null,overrideMaterial:null,isScene:!0};let Ve=!1;function We(){return T===null?W:1}let I=i;function zt(E,L){return t.getContext(E,L)}try{const E={alpha:!0,depth:s,stencil:r,antialias:a,premultipliedAlpha:c,preserveDrawingBuffer:l,powerPreference:u,failIfMajorPerformanceCaveat:f};if("setAttribute"in t&&t.setAttribute("data-engine",`three.js r${Mc}`),t.addEventListener("webglcontextlost",j,!1),t.addEventListener("webglcontextrestored",ce,!1),t.addEventListener("webglcontextcreationerror",fe,!1),I===null){const L="webgl2";if(I=zt(L,E),I===null)throw zt(L)?new Error("Error creating WebGL context with your selected attributes."):new Error("Error creating WebGL context.")}}catch(E){throw console.error("THREE.WebGLRenderer: "+E.message),E}let ze,$e,we,at,Pe,A,S,k,K,Z,q,Se,ae,he,qe,ee,pe,Ce,Re,me,Ge,De,ot,D;function ue(){ze=new W0(I),ze.init(),De=new Rv(I,ze),$e=new B0(I,ze,e,De),we=new Av(I),$e.reverseDepthBuffer&&we.buffers.depth.setReversed(!0),at=new $0(I),Pe=new fv,A=new Cv(I,ze,we,Pe,$e,De,at),S=new H0(x),k=new V0(x),K=new em(I),ot=new O0(I,K),Z=new X0(I,K,at,ot),q=new K0(I,Z,K,at),Re=new q0(I,$e,A),ee=new k0(Pe),Se=new uv(x,S,k,ze,$e,ot,ee),ae=new Fv(x,Pe),he=new hv,qe=new xv(ze),Ce=new N0(x,S,k,we,q,d,c),pe=new bv(x,q,$e),D=new Bv(I,at,$e,we),me=new F0(I,ze,at),Ge=new Y0(I,ze,at),at.programs=Se.programs,x.capabilities=$e,x.extensions=ze,x.properties=Pe,x.renderLists=he,x.shadowMap=pe,x.state=we,x.info=at}ue();const X=new Nv(x,I);this.xr=X,this.getContext=function(){return I},this.getContextAttributes=function(){return I.getContextAttributes()},this.forceContextLoss=function(){const E=ze.get("WEBGL_lose_context");E&&E.loseContext()},this.forceContextRestore=function(){const E=ze.get("WEBGL_lose_context");E&&E.restoreContext()},this.getPixelRatio=function(){return W},this.setPixelRatio=function(E){E!==void 0&&(W=E,this.setSize(B,F,!1))},this.getSize=function(E){return E.set(B,F)},this.setSize=function(E,L,H=!0){if(X.isPresenting){console.warn("THREE.WebGLRenderer: Can't change size while VR device is presenting.");return}B=E,F=L,t.width=Math.floor(E*W),t.height=Math.floor(L*W),H===!0&&(t.style.width=E+"px",t.style.height=L+"px"),this.setViewport(0,0,E,L)},this.getDrawingBufferSize=function(E){return E.set(B*W,F*W).floor()},this.setDrawingBufferSize=function(E,L,H){B=E,F=L,W=H,t.width=Math.floor(E*H),t.height=Math.floor(L*H),this.setViewport(0,0,E,L)},this.getCurrentViewport=function(E){return E.copy(v)},this.getViewport=function(E){return E.copy(se)},this.setViewport=function(E,L,H,V){E.isVector4?se.set(E.x,E.y,E.z,E.w):se.set(E,L,H,V),we.viewport(v.copy(se).multiplyScalar(W).round())},this.getScissor=function(E){return E.copy(ne)},this.setScissor=function(E,L,H,V){E.isVector4?ne.set(E.x,E.y,E.z,E.w):ne.set(E,L,H,V),we.scissor(M.copy(ne).multiplyScalar(W).round())},this.getScissorTest=function(){return ye},this.setScissorTest=function(E){we.setScissorTest(ye=E)},this.setOpaqueSort=function(E){N=E},this.setTransparentSort=function(E){J=E},this.getClearColor=function(E){return E.copy(Ce.getClearColor())},this.setClearColor=function(){Ce.setClearColor.apply(Ce,arguments)},this.getClearAlpha=function(){return Ce.getClearAlpha()},this.setClearAlpha=function(){Ce.setClearAlpha.apply(Ce,arguments)},this.clear=function(E=!0,L=!0,H=!0){let V=0;if(E){let U=!1;if(T!==null){const te=T.texture.format;U=te===Cc||te===wc||te===Ac}if(U){const te=T.texture.type,le=te===Pn||te===gi||te===Ss||te===qi||te===bc||te===Tc,ve=Ce.getClearColor(),xe=Ce.getClearAlpha(),Te=ve.r,Ae=ve.g,Me=ve.b;le?(m[0]=Te,m[1]=Ae,m[2]=Me,m[3]=xe,I.clearBufferuiv(I.COLOR,0,m)):(g[0]=Te,g[1]=Ae,g[2]=Me,g[3]=xe,I.clearBufferiv(I.COLOR,0,g))}else V|=I.COLOR_BUFFER_BIT}L&&(V|=I.DEPTH_BUFFER_BIT,I.clearDepth(this.capabilities.reverseDepthBuffer?0:1)),H&&(V|=I.STENCIL_BUFFER_BIT,this.state.buffers.stencil.setMask(4294967295)),I.clear(V)},this.clearColor=function(){this.clear(!0,!1,!1)},this.clearDepth=function(){this.clear(!1,!0,!1)},this.clearStencil=function(){this.clear(!1,!1,!0)},this.dispose=function(){t.removeEventListener("webglcontextlost",j,!1),t.removeEventListener("webglcontextrestored",ce,!1),t.removeEventListener("webglcontextcreationerror",fe,!1),he.dispose(),qe.dispose(),Pe.dispose(),S.dispose(),k.dispose(),q.dispose(),ot.dispose(),D.dispose(),Se.dispose(),X.dispose(),X.removeEventListener("sessionstart",Qc),X.removeEventListener("sessionend",el),ni.stop()};function j(E){E.preventDefault(),console.log("THREE.WebGLRenderer: Context Lost."),b=!0}function ce(){console.log("THREE.WebGLRenderer: Context Restored."),b=!1;const E=at.autoReset,L=pe.enabled,H=pe.autoUpdate,V=pe.needsUpdate,U=pe.type;ue(),at.autoReset=E,pe.enabled=L,pe.autoUpdate=H,pe.needsUpdate=V,pe.type=U}function fe(E){console.error("THREE.WebGLRenderer: A WebGL context could not be created. Reason: ",E.statusMessage)}function Xe(E){const L=E.target;L.removeEventListener("dispose",Xe),mt(L)}function mt(E){Lt(E),Pe.remove(E)}function Lt(E){const L=Pe.get(E).programs;L!==void 0&&(L.forEach(function(H){Se.releaseProgram(H)}),E.isShaderMaterial&&Se.releaseShaderCache(E))}this.renderBufferDirect=function(E,L,H,V,U,te){L===null&&(L=ke);const le=U.isMesh&&U.matrixWorld.determinant()<0,ve=Ch(E,L,H,V,U);we.setMaterial(V,le);let xe=H.index,Te=1;if(V.wireframe===!0){if(xe=Z.getWireframeAttribute(H),xe===void 0)return;Te=2}const Ae=H.drawRange,Me=H.attributes.position;let tt=Ae.start*Te,ct=(Ae.start+Ae.count)*Te;te!==null&&(tt=Math.max(tt,te.start*Te),ct=Math.min(ct,(te.start+te.count)*Te)),xe!==null?(tt=Math.max(tt,0),ct=Math.min(ct,xe.count)):Me!=null&&(tt=Math.max(tt,0),ct=Math.min(ct,Me.count));const ft=ct-tt;if(ft<0||ft===1/0)return;ot.setup(U,V,ve,H,xe);let Gt,Ze=me;if(xe!==null&&(Gt=K.get(xe),Ze=Ge,Ze.setIndex(Gt)),U.isMesh)V.wireframe===!0?(we.setLineWidth(V.wireframeLinewidth*We()),Ze.setMode(I.LINES)):Ze.setMode(I.TRIANGLES);else if(U.isLine){let Ee=V.linewidth;Ee===void 0&&(Ee=1),we.setLineWidth(Ee*We()),U.isLineSegments?Ze.setMode(I.LINES):U.isLineLoop?Ze.setMode(I.LINE_LOOP):Ze.setMode(I.LINE_STRIP)}else U.isPoints?Ze.setMode(I.POINTS):U.isSprite&&Ze.setMode(I.TRIANGLES);if(U.isBatchedMesh)if(U._multiDrawInstances!==null)Ze.renderMultiDrawInstances(U._multiDrawStarts,U._multiDrawCounts,U._multiDrawCount,U._multiDrawInstances);else if(ze.get("WEBGL_multi_draw"))Ze.renderMultiDraw(U._multiDrawStarts,U._multiDrawCounts,U._multiDrawCount);else{const Ee=U._multiDrawStarts,bt=U._multiDrawCounts,Je=U._multiDrawCount,Qt=xe?K.get(xe).bytesPerElement:1,Si=Pe.get(V).currentProgram.getUniforms();for(let Vt=0;Vt<Je;Vt++)Si.setValue(I,"_gl_DrawID",Vt),Ze.render(Ee[Vt]/Qt,bt[Vt])}else if(U.isInstancedMesh)Ze.renderInstances(tt,ft,U.count);else if(H.isInstancedBufferGeometry){const Ee=H._maxInstanceCount!==void 0?H._maxInstanceCount:1/0,bt=Math.min(H.instanceCount,Ee);Ze.renderInstances(tt,ft,bt)}else Ze.render(tt,ft)};function Ke(E,L,H){E.transparent===!0&&E.side===jt&&E.forceSinglePass===!1?(E.side=Bt,E.needsUpdate=!0,Vs(E,L,H),E.side=Kn,E.needsUpdate=!0,Vs(E,L,H),E.side=jt):Vs(E,L,H)}this.compile=function(E,L,H=null){H===null&&(H=E),h=qe.get(H),h.init(L),y.push(h),H.traverseVisible(function(U){U.isLight&&U.layers.test(L.layers)&&(h.pushLight(U),U.castShadow&&h.pushShadow(U))}),E!==H&&E.traverseVisible(function(U){U.isLight&&U.layers.test(L.layers)&&(h.pushLight(U),U.castShadow&&h.pushShadow(U))}),h.setupLights();const V=new Set;return E.traverse(function(U){if(!(U.isMesh||U.isPoints||U.isLine||U.isSprite))return;const te=U.material;if(te)if(Array.isArray(te))for(let le=0;le<te.length;le++){const ve=te[le];Ke(ve,H,U),V.add(ve)}else Ke(te,H,U),V.add(te)}),y.pop(),h=null,V},this.compileAsync=function(E,L,H=null){const V=this.compile(E,L,H);return new Promise(U=>{function te(){if(V.forEach(function(le){Pe.get(le).currentProgram.isReady()&&V.delete(le)}),V.size===0){U(E);return}setTimeout(te,10)}ze.get("KHR_parallel_shader_compile")!==null?te():setTimeout(te,10)})};let Ut=null;function _n(E){Ut&&Ut(E)}function Qc(){ni.stop()}function el(){ni.start()}const ni=new jf;ni.setAnimationLoop(_n),typeof self<"u"&&ni.setContext(self),this.setAnimationLoop=function(E){Ut=E,X.setAnimationLoop(E),E===null?ni.stop():ni.start()},X.addEventListener("sessionstart",Qc),X.addEventListener("sessionend",el),this.render=function(E,L){if(L!==void 0&&L.isCamera!==!0){console.error("THREE.WebGLRenderer.render: camera is not an instance of THREE.Camera.");return}if(b===!0)return;if(E.matrixWorldAutoUpdate===!0&&E.updateMatrixWorld(),L.parent===null&&L.matrixWorldAutoUpdate===!0&&L.updateMatrixWorld(),X.enabled===!0&&X.isPresenting===!0&&(X.cameraAutoUpdate===!0&&X.updateCamera(L),L=X.getCamera()),E.isScene===!0&&E.onBeforeRender(x,E,L,T),h=qe.get(E,y.length),h.init(L),y.push(h),de.multiplyMatrices(L.projectionMatrix,L.matrixWorldInverse),Le.setFromProjectionMatrix(de),Q=this.localClippingEnabled,Y=ee.init(this.clippingPlanes,Q),_=he.get(E,p.length),_.init(),p.push(_),X.enabled===!0&&X.isPresenting===!0){const te=x.xr.getDepthSensingMesh();te!==null&&Ro(te,L,-1/0,x.sortObjects)}Ro(E,L,0,x.sortObjects),_.finish(),x.sortObjects===!0&&_.sort(N,J),Ve=X.enabled===!1||X.isPresenting===!1||X.hasDepthSensing()===!1,Ve&&Ce.addToRenderList(_,E),this.info.render.frame++,Y===!0&&ee.beginShadows();const H=h.state.shadowsArray;pe.render(H,E,L),Y===!0&&ee.endShadows(),this.info.autoReset===!0&&this.info.reset();const V=_.opaque,U=_.transmissive;if(h.setupLights(),L.isArrayCamera){const te=L.cameras;if(U.length>0)for(let le=0,ve=te.length;le<ve;le++){const xe=te[le];nl(V,U,E,xe)}Ve&&Ce.render(E);for(let le=0,ve=te.length;le<ve;le++){const xe=te[le];tl(_,E,xe,xe.viewport)}}else U.length>0&&nl(V,U,E,L),Ve&&Ce.render(E),tl(_,E,L);T!==null&&(A.updateMultisampleRenderTarget(T),A.updateRenderTargetMipmap(T)),E.isScene===!0&&E.onAfterRender(x,E,L),ot.resetDefaultState(),R=-1,$=null,y.pop(),y.length>0?(h=y[y.length-1],Y===!0&&ee.setGlobalState(x.clippingPlanes,h.state.camera)):h=null,p.pop(),p.length>0?_=p[p.length-1]:_=null};function Ro(E,L,H,V){if(E.visible===!1)return;if(E.layers.test(L.layers)){if(E.isGroup)H=E.renderOrder;else if(E.isLOD)E.autoUpdate===!0&&E.update(L);else if(E.isLight)h.pushLight(E),E.castShadow&&h.pushShadow(E);else if(E.isSprite){if(!E.frustumCulled||Le.intersectsSprite(E)){V&&be.setFromMatrixPosition(E.matrixWorld).applyMatrix4(de);const le=q.update(E),ve=E.material;ve.visible&&_.push(E,le,ve,H,be.z,null)}}else if((E.isMesh||E.isLine||E.isPoints)&&(!E.frustumCulled||Le.intersectsObject(E))){const le=q.update(E),ve=E.material;if(V&&(E.boundingSphere!==void 0?(E.boundingSphere===null&&E.computeBoundingSphere(),be.copy(E.boundingSphere.center)):(le.boundingSphere===null&&le.computeBoundingSphere(),be.copy(le.boundingSphere.center)),be.applyMatrix4(E.matrixWorld).applyMatrix4(de)),Array.isArray(ve)){const xe=le.groups;for(let Te=0,Ae=xe.length;Te<Ae;Te++){const Me=xe[Te],tt=ve[Me.materialIndex];tt&&tt.visible&&_.push(E,le,tt,H,be.z,Me)}}else ve.visible&&_.push(E,le,ve,H,be.z,null)}}const te=E.children;for(let le=0,ve=te.length;le<ve;le++)Ro(te[le],L,H,V)}function tl(E,L,H,V){const U=E.opaque,te=E.transmissive,le=E.transparent;h.setupLightsView(H),Y===!0&&ee.setGlobalState(x.clippingPlanes,H),V&&we.viewport(v.copy(V)),U.length>0&&Gs(U,L,H),te.length>0&&Gs(te,L,H),le.length>0&&Gs(le,L,H),we.buffers.depth.setTest(!0),we.buffers.depth.setMask(!0),we.buffers.color.setMask(!0),we.setPolygonOffset(!1)}function nl(E,L,H,V){if((H.isScene===!0?H.overrideMaterial:null)!==null)return;h.state.transmissionRenderTarget[V.id]===void 0&&(h.state.transmissionRenderTarget[V.id]=new _i(1,1,{generateMipmaps:!0,type:ze.has("EXT_color_buffer_half_float")||ze.has("EXT_color_buffer_float")?Ps:Pn,minFilter:hi,samples:4,stencilBuffer:r,resolveDepthBuffer:!1,resolveStencilBuffer:!1,colorSpace:Qe.workingColorSpace}));const te=h.state.transmissionRenderTarget[V.id],le=V.viewport||v;te.setSize(le.z,le.w);const ve=x.getRenderTarget();x.setRenderTarget(te),x.getClearColor(P),O=x.getClearAlpha(),O<1&&x.setClearColor(16777215,.5),x.clear(),Ve&&Ce.render(H);const xe=x.toneMapping;x.toneMapping=Yn;const Te=V.viewport;if(V.viewport!==void 0&&(V.viewport=void 0),h.setupLightsView(V),Y===!0&&ee.setGlobalState(x.clippingPlanes,V),Gs(E,H,V),A.updateMultisampleRenderTarget(te),A.updateRenderTargetMipmap(te),ze.has("WEBGL_multisampled_render_to_texture")===!1){let Ae=!1;for(let Me=0,tt=L.length;Me<tt;Me++){const ct=L[Me],ft=ct.object,Gt=ct.geometry,Ze=ct.material,Ee=ct.group;if(Ze.side===jt&&ft.layers.test(V.layers)){const bt=Ze.side;Ze.side=Bt,Ze.needsUpdate=!0,il(ft,H,V,Gt,Ze,Ee),Ze.side=bt,Ze.needsUpdate=!0,Ae=!0}}Ae===!0&&(A.updateMultisampleRenderTarget(te),A.updateRenderTargetMipmap(te))}x.setRenderTarget(ve),x.setClearColor(P,O),Te!==void 0&&(V.viewport=Te),x.toneMapping=xe}function Gs(E,L,H){const V=L.isScene===!0?L.overrideMaterial:null;for(let U=0,te=E.length;U<te;U++){const le=E[U],ve=le.object,xe=le.geometry,Te=V===null?le.material:V,Ae=le.group;ve.layers.test(H.layers)&&il(ve,L,H,xe,Te,Ae)}}function il(E,L,H,V,U,te){E.onBeforeRender(x,L,H,V,U,te),E.modelViewMatrix.multiplyMatrices(H.matrixWorldInverse,E.matrixWorld),E.normalMatrix.getNormalMatrix(E.modelViewMatrix),U.onBeforeRender(x,L,H,V,E,te),U.transparent===!0&&U.side===jt&&U.forceSinglePass===!1?(U.side=Bt,U.needsUpdate=!0,x.renderBufferDirect(H,L,V,U,E,te),U.side=Kn,U.needsUpdate=!0,x.renderBufferDirect(H,L,V,U,E,te),U.side=jt):x.renderBufferDirect(H,L,V,U,E,te),E.onAfterRender(x,L,H,V,U,te)}function Vs(E,L,H){L.isScene!==!0&&(L=ke);const V=Pe.get(E),U=h.state.lights,te=h.state.shadowsArray,le=U.state.version,ve=Se.getParameters(E,U.state,te,L,H),xe=Se.getProgramCacheKey(ve);let Te=V.programs;V.environment=E.isMeshStandardMaterial?L.environment:null,V.fog=L.fog,V.envMap=(E.isMeshStandardMaterial?k:S).get(E.envMap||V.environment),V.envMapRotation=V.environment!==null&&E.envMap===null?L.environmentRotation:E.envMapRotation,Te===void 0&&(E.addEventListener("dispose",Xe),Te=new Map,V.programs=Te);let Ae=Te.get(xe);if(Ae!==void 0){if(V.currentProgram===Ae&&V.lightsStateVersion===le)return rl(E,ve),Ae}else ve.uniforms=Se.getUniforms(E),E.onBeforeCompile(ve,x),Ae=Se.acquireProgram(ve,xe),Te.set(xe,Ae),V.uniforms=ve.uniforms;const Me=V.uniforms;return(!E.isShaderMaterial&&!E.isRawShaderMaterial||E.clipping===!0)&&(Me.clippingPlanes=ee.uniform),rl(E,ve),V.needsLights=Ih(E),V.lightsStateVersion=le,V.needsLights&&(Me.ambientLightColor.value=U.state.ambient,Me.lightProbe.value=U.state.probe,Me.directionalLights.value=U.state.directional,Me.directionalLightShadows.value=U.state.directionalShadow,Me.spotLights.value=U.state.spot,Me.spotLightShadows.value=U.state.spotShadow,Me.rectAreaLights.value=U.state.rectArea,Me.ltc_1.value=U.state.rectAreaLTC1,Me.ltc_2.value=U.state.rectAreaLTC2,Me.pointLights.value=U.state.point,Me.pointLightShadows.value=U.state.pointShadow,Me.hemisphereLights.value=U.state.hemi,Me.directionalShadowMap.value=U.state.directionalShadowMap,Me.directionalShadowMatrix.value=U.state.directionalShadowMatrix,Me.spotShadowMap.value=U.state.spotShadowMap,Me.spotLightMatrix.value=U.state.spotLightMatrix,Me.spotLightMap.value=U.state.spotLightMap,Me.pointShadowMap.value=U.state.pointShadowMap,Me.pointShadowMatrix.value=U.state.pointShadowMatrix),V.currentProgram=Ae,V.uniformsList=null,Ae}function sl(E){if(E.uniformsList===null){const L=E.currentProgram.getUniforms();E.uniformsList=Rr.seqWithValue(L.seq,E.uniforms)}return E.uniformsList}function rl(E,L){const H=Pe.get(E);H.outputColorSpace=L.outputColorSpace,H.batching=L.batching,H.batchingColor=L.batchingColor,H.instancing=L.instancing,H.instancingColor=L.instancingColor,H.instancingMorph=L.instancingMorph,H.skinning=L.skinning,H.morphTargets=L.morphTargets,H.morphNormals=L.morphNormals,H.morphColors=L.morphColors,H.morphTargetsCount=L.morphTargetsCount,H.numClippingPlanes=L.numClippingPlanes,H.numIntersection=L.numClipIntersection,H.vertexAlphas=L.vertexAlphas,H.vertexTangents=L.vertexTangents,H.toneMapping=L.toneMapping}function Ch(E,L,H,V,U){L.isScene!==!0&&(L=ke),A.resetTextureUnits();const te=L.fog,le=V.isMeshStandardMaterial?L.environment:null,ve=T===null?x.outputColorSpace:T.isXRRenderTarget===!0?T.texture.colorSpace:Qn,xe=(V.isMeshStandardMaterial?k:S).get(V.envMap||le),Te=V.vertexColors===!0&&!!H.attributes.color&&H.attributes.color.itemSize===4,Ae=!!H.attributes.tangent&&(!!V.normalMap||V.anisotropy>0),Me=!!H.morphAttributes.position,tt=!!H.morphAttributes.normal,ct=!!H.morphAttributes.color;let ft=Yn;V.toneMapped&&(T===null||T.isXRRenderTarget===!0)&&(ft=x.toneMapping);const Gt=H.morphAttributes.position||H.morphAttributes.normal||H.morphAttributes.color,Ze=Gt!==void 0?Gt.length:0,Ee=Pe.get(V),bt=h.state.lights;if(Y===!0&&(Q===!0||E!==$)){const $t=E===$&&V.id===R;ee.setState(V,E,$t)}let Je=!1;V.version===Ee.__version?(Ee.needsLights&&Ee.lightsStateVersion!==bt.state.version||Ee.outputColorSpace!==ve||U.isBatchedMesh&&Ee.batching===!1||!U.isBatchedMesh&&Ee.batching===!0||U.isBatchedMesh&&Ee.batchingColor===!0&&U.colorTexture===null||U.isBatchedMesh&&Ee.batchingColor===!1&&U.colorTexture!==null||U.isInstancedMesh&&Ee.instancing===!1||!U.isInstancedMesh&&Ee.instancing===!0||U.isSkinnedMesh&&Ee.skinning===!1||!U.isSkinnedMesh&&Ee.skinning===!0||U.isInstancedMesh&&Ee.instancingColor===!0&&U.instanceColor===null||U.isInstancedMesh&&Ee.instancingColor===!1&&U.instanceColor!==null||U.isInstancedMesh&&Ee.instancingMorph===!0&&U.morphTexture===null||U.isInstancedMesh&&Ee.instancingMorph===!1&&U.morphTexture!==null||Ee.envMap!==xe||V.fog===!0&&Ee.fog!==te||Ee.numClippingPlanes!==void 0&&(Ee.numClippingPlanes!==ee.numPlanes||Ee.numIntersection!==ee.numIntersection)||Ee.vertexAlphas!==Te||Ee.vertexTangents!==Ae||Ee.morphTargets!==Me||Ee.morphNormals!==tt||Ee.morphColors!==ct||Ee.toneMapping!==ft||Ee.morphTargetsCount!==Ze)&&(Je=!0):(Je=!0,Ee.__version=V.version);let Qt=Ee.currentProgram;Je===!0&&(Qt=Vs(V,L,U));let Si=!1,Vt=!1,Io=!1;const dt=Qt.getUniforms(),Ln=Ee.uniforms;if(we.useProgram(Qt.program)&&(Si=!0,Vt=!0,Io=!0),V.id!==R&&(R=V.id,Vt=!0),Si||$!==E){$e.reverseDepthBuffer?(_e.copy(E.projectionMatrix),Cp(_e),Rp(_e),dt.setValue(I,"projectionMatrix",_e)):dt.setValue(I,"projectionMatrix",E.projectionMatrix),dt.setValue(I,"viewMatrix",E.matrixWorldInverse);const $t=dt.map.cameraPosition;$t!==void 0&&$t.setValue(I,Ie.setFromMatrixPosition(E.matrixWorld)),$e.logarithmicDepthBuffer&&dt.setValue(I,"logDepthBufFC",2/(Math.log(E.far+1)/Math.LN2)),(V.isMeshPhongMaterial||V.isMeshToonMaterial||V.isMeshLambertMaterial||V.isMeshBasicMaterial||V.isMeshStandardMaterial||V.isShaderMaterial)&&dt.setValue(I,"isOrthographic",E.isOrthographicCamera===!0),$!==E&&($=E,Vt=!0,Io=!0)}if(U.isSkinnedMesh){dt.setOptional(I,U,"bindMatrix"),dt.setOptional(I,U,"bindMatrixInverse");const $t=U.skeleton;$t&&($t.boneTexture===null&&$t.computeBoneTexture(),dt.setValue(I,"boneTexture",$t.boneTexture,A))}U.isBatchedMesh&&(dt.setOptional(I,U,"batchingTexture"),dt.setValue(I,"batchingTexture",U._matricesTexture,A),dt.setOptional(I,U,"batchingIdTexture"),dt.setValue(I,"batchingIdTexture",U._indirectTexture,A),dt.setOptional(I,U,"batchingColorTexture"),U._colorsTexture!==null&&dt.setValue(I,"batchingColorTexture",U._colorsTexture,A));const Po=H.morphAttributes;if((Po.position!==void 0||Po.normal!==void 0||Po.color!==void 0)&&Re.update(U,H,Qt),(Vt||Ee.receiveShadow!==U.receiveShadow)&&(Ee.receiveShadow=U.receiveShadow,dt.setValue(I,"receiveShadow",U.receiveShadow)),V.isMeshGouraudMaterial&&V.envMap!==null&&(Ln.envMap.value=xe,Ln.flipEnvMap.value=xe.isCubeTexture&&xe.isRenderTargetTexture===!1?-1:1),V.isMeshStandardMaterial&&V.envMap===null&&L.environment!==null&&(Ln.envMapIntensity.value=L.environmentIntensity),Vt&&(dt.setValue(I,"toneMappingExposure",x.toneMappingExposure),Ee.needsLights&&Rh(Ln,Io),te&&V.fog===!0&&ae.refreshFogUniforms(Ln,te),ae.refreshMaterialUniforms(Ln,V,W,F,h.state.transmissionRenderTarget[E.id]),Rr.upload(I,sl(Ee),Ln,A)),V.isShaderMaterial&&V.uniformsNeedUpdate===!0&&(Rr.upload(I,sl(Ee),Ln,A),V.uniformsNeedUpdate=!1),V.isSpriteMaterial&&dt.setValue(I,"center",U.center),dt.setValue(I,"modelViewMatrix",U.modelViewMatrix),dt.setValue(I,"normalMatrix",U.normalMatrix),dt.setValue(I,"modelMatrix",U.matrixWorld),V.isShaderMaterial||V.isRawShaderMaterial){const $t=V.uniformsGroups;for(let Do=0,Ph=$t.length;Do<Ph;Do++){const ol=$t[Do];D.update(ol,Qt),D.bind(ol,Qt)}}return Qt}function Rh(E,L){E.ambientLightColor.needsUpdate=L,E.lightProbe.needsUpdate=L,E.directionalLights.needsUpdate=L,E.directionalLightShadows.needsUpdate=L,E.pointLights.needsUpdate=L,E.pointLightShadows.needsUpdate=L,E.spotLights.needsUpdate=L,E.spotLightShadows.needsUpdate=L,E.rectAreaLights.needsUpdate=L,E.hemisphereLights.needsUpdate=L}function Ih(E){return E.isMeshLambertMaterial||E.isMeshToonMaterial||E.isMeshPhongMaterial||E.isMeshStandardMaterial||E.isShadowMaterial||E.isShaderMaterial&&E.lights===!0}this.getActiveCubeFace=function(){return C},this.getActiveMipmapLevel=function(){return w},this.getRenderTarget=function(){return T},this.setRenderTargetTextures=function(E,L,H){Pe.get(E.texture).__webglTexture=L,Pe.get(E.depthTexture).__webglTexture=H;const V=Pe.get(E);V.__hasExternalTextures=!0,V.__autoAllocateDepthBuffer=H===void 0,V.__autoAllocateDepthBuffer||ze.has("WEBGL_multisampled_render_to_texture")===!0&&(console.warn("THREE.WebGLRenderer: Render-to-texture extension was disabled because an external texture was provided"),V.__useRenderToTexture=!1)},this.setRenderTargetFramebuffer=function(E,L){const H=Pe.get(E);H.__webglFramebuffer=L,H.__useDefaultFramebuffer=L===void 0},this.setRenderTarget=function(E,L=0,H=0){T=E,C=L,w=H;let V=!0,U=null,te=!1,le=!1;if(E){const xe=Pe.get(E);if(xe.__useDefaultFramebuffer!==void 0)we.bindFramebuffer(I.FRAMEBUFFER,null),V=!1;else if(xe.__webglFramebuffer===void 0)A.setupRenderTarget(E);else if(xe.__hasExternalTextures)A.rebindTextures(E,Pe.get(E.texture).__webglTexture,Pe.get(E.depthTexture).__webglTexture);else if(E.depthBuffer){const Me=E.depthTexture;if(xe.__boundDepthTexture!==Me){if(Me!==null&&Pe.has(Me)&&(E.width!==Me.image.width||E.height!==Me.image.height))throw new Error("WebGLRenderTarget: Attached DepthTexture is initialized to the incorrect size.");A.setupDepthRenderbuffer(E)}}const Te=E.texture;(Te.isData3DTexture||Te.isDataArrayTexture||Te.isCompressedArrayTexture)&&(le=!0);const Ae=Pe.get(E).__webglFramebuffer;E.isWebGLCubeRenderTarget?(Array.isArray(Ae[L])?U=Ae[L][H]:U=Ae[L],te=!0):E.samples>0&&A.useMultisampledRTT(E)===!1?U=Pe.get(E).__webglMultisampledFramebuffer:Array.isArray(Ae)?U=Ae[H]:U=Ae,v.copy(E.viewport),M.copy(E.scissor),G=E.scissorTest}else v.copy(se).multiplyScalar(W).floor(),M.copy(ne).multiplyScalar(W).floor(),G=ye;if(we.bindFramebuffer(I.FRAMEBUFFER,U)&&V&&we.drawBuffers(E,U),we.viewport(v),we.scissor(M),we.setScissorTest(G),te){const xe=Pe.get(E.texture);I.framebufferTexture2D(I.FRAMEBUFFER,I.COLOR_ATTACHMENT0,I.TEXTURE_CUBE_MAP_POSITIVE_X+L,xe.__webglTexture,H)}else if(le){const xe=Pe.get(E.texture),Te=L||0;I.framebufferTextureLayer(I.FRAMEBUFFER,I.COLOR_ATTACHMENT0,xe.__webglTexture,H||0,Te)}R=-1},this.readRenderTargetPixels=function(E,L,H,V,U,te,le){if(!(E&&E.isWebGLRenderTarget)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");return}let ve=Pe.get(E).__webglFramebuffer;if(E.isWebGLCubeRenderTarget&&le!==void 0&&(ve=ve[le]),ve){we.bindFramebuffer(I.FRAMEBUFFER,ve);try{const xe=E.texture,Te=xe.format,Ae=xe.type;if(!$e.textureFormatReadable(Te)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.");return}if(!$e.textureTypeReadable(Ae)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.");return}L>=0&&L<=E.width-V&&H>=0&&H<=E.height-U&&I.readPixels(L,H,V,U,De.convert(Te),De.convert(Ae),te)}finally{const xe=T!==null?Pe.get(T).__webglFramebuffer:null;we.bindFramebuffer(I.FRAMEBUFFER,xe)}}},this.readRenderTargetPixelsAsync=async function(E,L,H,V,U,te,le){if(!(E&&E.isWebGLRenderTarget))throw new Error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");let ve=Pe.get(E).__webglFramebuffer;if(E.isWebGLCubeRenderTarget&&le!==void 0&&(ve=ve[le]),ve){const xe=E.texture,Te=xe.format,Ae=xe.type;if(!$e.textureFormatReadable(Te))throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.");if(!$e.textureTypeReadable(Ae))throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.");if(L>=0&&L<=E.width-V&&H>=0&&H<=E.height-U){we.bindFramebuffer(I.FRAMEBUFFER,ve);const Me=I.createBuffer();I.bindBuffer(I.PIXEL_PACK_BUFFER,Me),I.bufferData(I.PIXEL_PACK_BUFFER,te.byteLength,I.STREAM_READ),I.readPixels(L,H,V,U,De.convert(Te),De.convert(Ae),0);const tt=T!==null?Pe.get(T).__webglFramebuffer:null;we.bindFramebuffer(I.FRAMEBUFFER,tt);const ct=I.fenceSync(I.SYNC_GPU_COMMANDS_COMPLETE,0);return I.flush(),await wp(I,ct,4),I.bindBuffer(I.PIXEL_PACK_BUFFER,Me),I.getBufferSubData(I.PIXEL_PACK_BUFFER,0,te),I.deleteBuffer(Me),I.deleteSync(ct),te}else throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.")}},this.copyFramebufferToTexture=function(E,L=null,H=0){E.isTexture!==!0&&(Cr("WebGLRenderer: copyFramebufferToTexture function signature has changed."),L=arguments[0]||null,E=arguments[1]);const V=Math.pow(2,-H),U=Math.floor(E.image.width*V),te=Math.floor(E.image.height*V),le=L!==null?L.x:0,ve=L!==null?L.y:0;A.setTexture2D(E,0),I.copyTexSubImage2D(I.TEXTURE_2D,H,0,0,le,ve,U,te),we.unbindTexture()},this.copyTextureToTexture=function(E,L,H=null,V=null,U=0){E.isTexture!==!0&&(Cr("WebGLRenderer: copyTextureToTexture function signature has changed."),V=arguments[0]||null,E=arguments[1],L=arguments[2],U=arguments[3]||0,H=null);let te,le,ve,xe,Te,Ae;H!==null?(te=H.max.x-H.min.x,le=H.max.y-H.min.y,ve=H.min.x,xe=H.min.y):(te=E.image.width,le=E.image.height,ve=0,xe=0),V!==null?(Te=V.x,Ae=V.y):(Te=0,Ae=0);const Me=De.convert(L.format),tt=De.convert(L.type);A.setTexture2D(L,0),I.pixelStorei(I.UNPACK_FLIP_Y_WEBGL,L.flipY),I.pixelStorei(I.UNPACK_PREMULTIPLY_ALPHA_WEBGL,L.premultiplyAlpha),I.pixelStorei(I.UNPACK_ALIGNMENT,L.unpackAlignment);const ct=I.getParameter(I.UNPACK_ROW_LENGTH),ft=I.getParameter(I.UNPACK_IMAGE_HEIGHT),Gt=I.getParameter(I.UNPACK_SKIP_PIXELS),Ze=I.getParameter(I.UNPACK_SKIP_ROWS),Ee=I.getParameter(I.UNPACK_SKIP_IMAGES),bt=E.isCompressedTexture?E.mipmaps[U]:E.image;I.pixelStorei(I.UNPACK_ROW_LENGTH,bt.width),I.pixelStorei(I.UNPACK_IMAGE_HEIGHT,bt.height),I.pixelStorei(I.UNPACK_SKIP_PIXELS,ve),I.pixelStorei(I.UNPACK_SKIP_ROWS,xe),E.isDataTexture?I.texSubImage2D(I.TEXTURE_2D,U,Te,Ae,te,le,Me,tt,bt.data):E.isCompressedTexture?I.compressedTexSubImage2D(I.TEXTURE_2D,U,Te,Ae,bt.width,bt.height,Me,bt.data):I.texSubImage2D(I.TEXTURE_2D,U,Te,Ae,te,le,Me,tt,bt),I.pixelStorei(I.UNPACK_ROW_LENGTH,ct),I.pixelStorei(I.UNPACK_IMAGE_HEIGHT,ft),I.pixelStorei(I.UNPACK_SKIP_PIXELS,Gt),I.pixelStorei(I.UNPACK_SKIP_ROWS,Ze),I.pixelStorei(I.UNPACK_SKIP_IMAGES,Ee),U===0&&L.generateMipmaps&&I.generateMipmap(I.TEXTURE_2D),we.unbindTexture()},this.copyTextureToTexture3D=function(E,L,H=null,V=null,U=0){E.isTexture!==!0&&(Cr("WebGLRenderer: copyTextureToTexture3D function signature has changed."),H=arguments[0]||null,V=arguments[1]||null,E=arguments[2],L=arguments[3],U=arguments[4]||0);let te,le,ve,xe,Te,Ae,Me,tt,ct;const ft=E.isCompressedTexture?E.mipmaps[U]:E.image;H!==null?(te=H.max.x-H.min.x,le=H.max.y-H.min.y,ve=H.max.z-H.min.z,xe=H.min.x,Te=H.min.y,Ae=H.min.z):(te=ft.width,le=ft.height,ve=ft.depth,xe=0,Te=0,Ae=0),V!==null?(Me=V.x,tt=V.y,ct=V.z):(Me=0,tt=0,ct=0);const Gt=De.convert(L.format),Ze=De.convert(L.type);let Ee;if(L.isData3DTexture)A.setTexture3D(L,0),Ee=I.TEXTURE_3D;else if(L.isDataArrayTexture||L.isCompressedArrayTexture)A.setTexture2DArray(L,0),Ee=I.TEXTURE_2D_ARRAY;else{console.warn("THREE.WebGLRenderer.copyTextureToTexture3D: only supports THREE.DataTexture3D and THREE.DataTexture2DArray.");return}I.pixelStorei(I.UNPACK_FLIP_Y_WEBGL,L.flipY),I.pixelStorei(I.UNPACK_PREMULTIPLY_ALPHA_WEBGL,L.premultiplyAlpha),I.pixelStorei(I.UNPACK_ALIGNMENT,L.unpackAlignment);const bt=I.getParameter(I.UNPACK_ROW_LENGTH),Je=I.getParameter(I.UNPACK_IMAGE_HEIGHT),Qt=I.getParameter(I.UNPACK_SKIP_PIXELS),Si=I.getParameter(I.UNPACK_SKIP_ROWS),Vt=I.getParameter(I.UNPACK_SKIP_IMAGES);I.pixelStorei(I.UNPACK_ROW_LENGTH,ft.width),I.pixelStorei(I.UNPACK_IMAGE_HEIGHT,ft.height),I.pixelStorei(I.UNPACK_SKIP_PIXELS,xe),I.pixelStorei(I.UNPACK_SKIP_ROWS,Te),I.pixelStorei(I.UNPACK_SKIP_IMAGES,Ae),E.isDataTexture||E.isData3DTexture?I.texSubImage3D(Ee,U,Me,tt,ct,te,le,ve,Gt,Ze,ft.data):L.isCompressedArrayTexture?I.compressedTexSubImage3D(Ee,U,Me,tt,ct,te,le,ve,Gt,ft.data):I.texSubImage3D(Ee,U,Me,tt,ct,te,le,ve,Gt,Ze,ft),I.pixelStorei(I.UNPACK_ROW_LENGTH,bt),I.pixelStorei(I.UNPACK_IMAGE_HEIGHT,Je),I.pixelStorei(I.UNPACK_SKIP_PIXELS,Qt),I.pixelStorei(I.UNPACK_SKIP_ROWS,Si),I.pixelStorei(I.UNPACK_SKIP_IMAGES,Vt),U===0&&L.generateMipmaps&&I.generateMipmap(Ee),we.unbindTexture()},this.initRenderTarget=function(E){Pe.get(E).__webglFramebuffer===void 0&&A.setupRenderTarget(E)},this.initTexture=function(E){E.isCubeTexture?A.setTextureCube(E,0):E.isData3DTexture?A.setTexture3D(E,0):E.isDataArrayTexture||E.isCompressedArrayTexture?A.setTexture2DArray(E,0):A.setTexture2D(E,0),we.unbindTexture()},this.resetState=function(){C=0,w=0,T=null,we.reset(),ot.reset()},typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}get coordinateSystem(){return Rn}get outputColorSpace(){return this._outputColorSpace}set outputColorSpace(e){this._outputColorSpace=e;const t=this.getContext();t.drawingBufferColorSpace=e===Rc?"display-p3":"srgb",t.unpackColorSpace=Qe.workingColorSpace===lo?"display-p3":"srgb"}}class Hv extends kt{constructor(){super(),this.isScene=!0,this.type="Scene",this.background=null,this.environment=null,this.fog=null,this.backgroundBlurriness=0,this.backgroundIntensity=1,this.backgroundRotation=new Dn,this.environmentIntensity=1,this.environmentRotation=new Dn,this.overrideMaterial=null,typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}copy(e,t){return super.copy(e,t),e.background!==null&&(this.background=e.background.clone()),e.environment!==null&&(this.environment=e.environment.clone()),e.fog!==null&&(this.fog=e.fog.clone()),this.backgroundBlurriness=e.backgroundBlurriness,this.backgroundIntensity=e.backgroundIntensity,this.backgroundRotation.copy(e.backgroundRotation),this.environmentIntensity=e.environmentIntensity,this.environmentRotation.copy(e.environmentRotation),e.overrideMaterial!==null&&(this.overrideMaterial=e.overrideMaterial.clone()),this.matrixAutoUpdate=e.matrixAutoUpdate,this}toJSON(e){const t=super.toJSON(e);return this.fog!==null&&(t.object.fog=this.fog.toJSON()),this.backgroundBlurriness>0&&(t.object.backgroundBlurriness=this.backgroundBlurriness),this.backgroundIntensity!==1&&(t.object.backgroundIntensity=this.backgroundIntensity),t.object.backgroundRotation=this.backgroundRotation.toArray(),this.environmentIntensity!==1&&(t.object.environmentIntensity=this.environmentIntensity),t.object.environmentRotation=this.environmentRotation.toArray(),t}}class Pc extends Pt{constructor(e=null,t=1,i=1,s,r,o,a,c,l=Et,u=Et,f,d){super(null,o,a,c,l,u,s,r,f,d),this.isDataTexture=!0,this.image={data:e,width:t,height:i},this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}}class id extends Ns{constructor(e){super(),this.isLineBasicMaterial=!0,this.type="LineBasicMaterial",this.color=new et(16777215),this.map=null,this.linewidth=1,this.linecap="round",this.linejoin="round",this.fog=!0,this.setValues(e)}copy(e){return super.copy(e),this.color.copy(e.color),this.map=e.map,this.linewidth=e.linewidth,this.linecap=e.linecap,this.linejoin=e.linejoin,this.fog=e.fog,this}}const Wr=new z,Xr=new z,eu=new pt,ds=new zf,dr=new uo,ua=new z,tu=new z;class zv extends kt{constructor(e=new Dt,t=new id){super(),this.isLine=!0,this.type="Line",this.geometry=e,this.material=t,this.updateMorphTargets()}copy(e,t){return super.copy(e,t),this.material=Array.isArray(e.material)?e.material.slice():e.material,this.geometry=e.geometry,this}computeLineDistances(){const e=this.geometry;if(e.index===null){const t=e.attributes.position,i=[0];for(let s=1,r=t.count;s<r;s++)Wr.fromBufferAttribute(t,s-1),Xr.fromBufferAttribute(t,s),i[s]=i[s-1],i[s]+=Wr.distanceTo(Xr);e.setAttribute("lineDistance",new _t(i,1))}else console.warn("THREE.Line.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.");return this}raycast(e,t){const i=this.geometry,s=this.matrixWorld,r=e.params.Line.threshold,o=i.drawRange;if(i.boundingSphere===null&&i.computeBoundingSphere(),dr.copy(i.boundingSphere),dr.applyMatrix4(s),dr.radius+=r,e.ray.intersectsSphere(dr)===!1)return;eu.copy(s).invert(),ds.copy(e.ray).applyMatrix4(eu);const a=r/((this.scale.x+this.scale.y+this.scale.z)/3),c=a*a,l=this.isLineSegments?2:1,u=i.index,d=i.attributes.position;if(u!==null){const m=Math.max(0,o.start),g=Math.min(u.count,o.start+o.count);for(let _=m,h=g-1;_<h;_+=l){const p=u.getX(_),y=u.getX(_+1),x=hr(this,e,ds,c,p,y);x&&t.push(x)}if(this.isLineLoop){const _=u.getX(g-1),h=u.getX(m),p=hr(this,e,ds,c,_,h);p&&t.push(p)}}else{const m=Math.max(0,o.start),g=Math.min(d.count,o.start+o.count);for(let _=m,h=g-1;_<h;_+=l){const p=hr(this,e,ds,c,_,_+1);p&&t.push(p)}if(this.isLineLoop){const _=hr(this,e,ds,c,g-1,m);_&&t.push(_)}}}updateMorphTargets(){const t=this.geometry.morphAttributes,i=Object.keys(t);if(i.length>0){const s=t[i[0]];if(s!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let r=0,o=s.length;r<o;r++){const a=s[r].name||String(r);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=r}}}}}function hr(n,e,t,i,s,r){const o=n.geometry.attributes.position;if(Wr.fromBufferAttribute(o,s),Xr.fromBufferAttribute(o,r),t.distanceSqToSegment(Wr,Xr,ua,tu)>i)return;ua.applyMatrix4(n.matrixWorld);const c=e.ray.origin.distanceTo(ua);if(!(c<e.near||c>e.far))return{distance:c,point:tu.clone().applyMatrix4(n.matrixWorld),index:s,face:null,faceIndex:null,barycoord:null,object:n}}const nu=new z,iu=new z;class Gv extends zv{constructor(e,t){super(e,t),this.isLineSegments=!0,this.type="LineSegments"}computeLineDistances(){const e=this.geometry;if(e.index===null){const t=e.attributes.position,i=[];for(let s=0,r=t.count;s<r;s+=2)nu.fromBufferAttribute(t,s),iu.fromBufferAttribute(t,s+1),i[s]=s===0?0:i[s-1],i[s+1]=i[s]+nu.distanceTo(iu);e.setAttribute("lineDistance",new _t(i,1))}else console.warn("THREE.LineSegments.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.");return this}}typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("register",{detail:{revision:Mc}}));typeof window<"u"&&(window.__THREE__?console.warn("WARNING: Multiple instances of Three.js being imported."):window.__THREE__=Mc);function su(n){if(n.format!=="rgba"||!n.bytes)throw new Error("textureFromRgba: expected an rgba ImagePixels with bytes");const e=new Uint8Array(new ArrayBuffer(n.bytes.length));e.set(n.bytes);const t=new Pc(e,n.width,n.height,Ft);return t.magFilter=Et,t.minFilter=Et,t.flipY=!1,t.generateMipmaps=!1,t.needsUpdate=!0,t}function Vv(n,e){const t=e/255;return[Math.round(n.dark[0]+(n.light[0]-n.dark[0])*t),Math.round(n.dark[1]+(n.light[1]-n.dark[1])*t),Math.round(n.dark[2]+(n.light[2]-n.dark[2])*t)]}function Wv(n,e){const t=n.color;if(t.format!=="rgba"||!t.bytes)throw new Error("bakeTintedRgba: color plane must be rgba with bytes");const i=t.bytes,s=new Uint8Array(new ArrayBuffer(i.length));s.set(i);const r=n.remap?.bytes;if(!r)return s;for(let o=0;o<s.length;o+=4)if(r[o+3]>0){const[a,c,l]=Vv(e,r[o]);s[o]=a,s[o+1]=c,s[o+2]=l}return s}function Xv(n,e){const t=Wv(n,e),i=new Pc(t,n.color.width,n.color.height,Ft);return i.magFilter=Et,i.minFilter=Et,i.flipY=!1,i.generateMipmaps=!1,i.needsUpdate=!0,i}class Yv{untinted=new Map;tinted=new Map;terrain=new Map;spriteColor(e){let t=this.untinted.get(e.name);return t||(t=su(e.color),this.untinted.set(e.name,t)),t}spriteTinted(e,t,i){if(!e.remap?.bytes)return this.spriteColor(e);const s=`${e.name}#${t}`;let r=this.tinted.get(s);return r||(r=Xv(e,i),this.tinted.set(s,r)),r}terrainAtlas(e){let t=this.terrain.get(e.theater);return t||(t=su(e.atlas),this.terrain.set(e.theater,t)),t}dispose(){for(const e of this.untinted.values())e.dispose();for(const e of this.tinted.values())e.dispose();for(const e of this.terrain.values())e.dispose();this.untinted.clear(),this.tinted.clear(),this.terrain.clear()}}function $v(n,e,t,i,s,r){const o=n-$n-s,a=e-qn-r,c=o+t,l=a+i;return[o,a,c,a,c,l,o,l]}function qv(n,e,t){for(const i of n.tiles)if(i.tileIndex===e&&i.subTile===t)return i;return n.tiles[0]}function Kv(n,e,t){const i=t.terrainAtlas(e),s=e.atlas.width,r=e.atlas.height,o=[],a=[],c=[];let l=0;const u=[],f=[],d=[],m=[];let g=0,_=!1;for(let T=0;T<n.height;T++)for(let R=0;R<n.width;R++){const $=T*n.width+R,v=n.tileNum?n.tileNum[$]:e.tiles[0]?.tileIndex??0;if(n.tileNum&&v===65535)continue;const M=n.subTile?n.subTile[$]:0,G=n.heightLevel?n.heightLevel[$]:0,P=qv(e,v,M);if(!P||P.w===0||P.h===0)continue;const O=Gn(R,T,G),B=Hi(R,T),F=P.anchorX??0,W=P.anchorY??0,N=$v(O.sx,O.sy,P.w,P.h,F,W);for(let Y=0;Y<4;Y++)o.push(N[Y*2],-N[Y*2+1],B*.001);const J=P.x/s,se=(P.x+P.w)/s,ne=P.y/r,ye=(P.y+P.h)/r;a.push(J,ne,se,ne,se,ye,J,ye),c.push(l,l+1,l+2,l,l+2,l+3),l+=4;const Le=n.oreByCell?n.oreByCell[$]:0;if(Le>0){_=!0;const Y=.6,Q=[O.sx,O.sy-qn*Y,O.sx+$n*Y,O.sy,O.sx,O.sy+qn*Y,O.sx-$n*Y,O.sy],_e=Math.min(Le,12)/12,de=.55,Ie=.62,be=.18,ke=.25+.55*_e;m.push({cellIdx:$,colorBase:g*4,lastBails:Le});for(let Ve=0;Ve<4;Ve++)u.push(Q[Ve*2],-Q[Ve*2+1],B*.001+5e-4),f.push(de,Ie,be,ke);d.push(g,g+1,g+2,g,g+2,g+3),g+=4}}const h=new Dt;h.setAttribute("position",new _t(o,3)),h.setAttribute("uv",new _t(a,2)),h.setIndex(c);const p=new Jt({map:i,transparent:!0,alphaTest:.01,side:jt}),y=new xt(h,p);y.renderOrder=0,y.frustumCulled=!1;let x,b,C,w;return _&&(b=new Dt,b.setAttribute("position",new _t(u,3)),w=new _t(f,4),b.setAttribute("color",w),b.setIndex(d),C=new Jt({vertexColors:!0,transparent:!0,side:jt}),x=new xt(b,C),x.renderOrder=1,x.frustumCulled=!1),{floor:y,ore:x,updateOre(T){if(!w||m.length===0)return;const R=w.array;let $=!1;for(const v of m){const M=v.cellIdx<T.length?T[v.cellIdx]:0;if(M===v.lastBails)continue;v.lastBails=M,$=!0;const G=M>0?.25+.55*(Math.min(M,12)/12):0;R[v.colorBase+3]=G,R[v.colorBase+7]=G,R[v.colorBase+11]=G,R[v.colorBase+15]=G}$&&(w.needsUpdate=!0)},dispose(){h.dispose(),p.dispose(),b?.dispose(),C?.dispose()}}}function jv(n,e){const t=e>0?e:1;return Math.floor(n/t)}function Zv(n,e,t){if(e<=1)return 0;const i=t>0?t:1;return(Math.floor(n/i)%e+e)%e}function Jv(n,e,t,i){if(t<=0)return{playing:!1,frame:-1};const s=i>0?i:1,r=n-e;if(r<0)return{playing:!1,frame:-1};const o=Math.floor(r/s);return o>=t?{playing:!1,frame:-1}:{playing:!0,frame:o}}function Qv(n,e,t,i){if(t<=0)return{building:!1,fraction:1};const s=i>0?i:1,r=n-e;if(r<0)return{building:!0,fraction:1/t};const o=Math.floor(r/s);return o>=t?{building:!1,fraction:1}:{building:!0,fraction:(o+1)/t}}var It;(function(n){n[n.Unexplored=0]="Unexplored",n[n.Explored=1]="Explored",n[n.Visible=2]="Visible"})(It||(It={}));const Yr={width:0,height:0,enabled:!1,cellState:()=>It.Visible},sd=0;function ex(n){switch(n){case It.Visible:return 0;case It.Explored:return sd;default:return 1}}function tx(n,e,t){return e<0||t<0||e>=n.width||t>=n.height?1:ex(n.cellState(e,t))}function rd(n,e,t,i,s,r){if(!n.enabled||e)return!0;const o=s>0?s:1,a=r>0?r:1;for(let c=0;c<a;c++)for(let l=0;l<o;l++)if(n.cellState(t+l,i+c)===It.Visible)return!0;return!1}function nx(n,e){const t=n/$n,i=e/qn;return{cellX:(t+i)/2,cellY:(i-t)/2}}const An=1;function ix(n,e,t,i){const{cellX:s,cellY:r}=nx(n,e),o=t+2*An,a=i+2*An;return{u:(s+An+.5)/o,v:(r+An+.5)/a}}function sx(n,e){const t=[Gn(0,0,0),Gn(n,0,0),Gn(0,e,0),Gn(n,e,0)];let i=1/0,s=1/0,r=-1/0,o=-1/0;for(const a of t)a.sx<i&&(i=a.sx),a.sx>r&&(r=a.sx),a.sy<s&&(s=a.sy),a.sy>o&&(o=a.sy);return{minX:i-$n,maxX:r+$n,minY:s-qn,maxY:o+qn}}class Tn{group=new Vn;mesh;geom;material;texture;texelBuf;mapW=0;mapH=0;static SHROUD_COLOR=0;static SHROUD_Z=.95;constructor(){this.group.renderOrder=900}sync(e){if(!e.enabled||e.width<=0||e.height<=0){this.clear();return}(!this.texture||this.mapW!==e.width||this.mapH!==e.height)&&this.buildForDims(e.width,e.height);const t=this.texelBuf,i=e.width+2*An,[s,r,o]=[Tn.SHROUD_COLOR>>16&255,Tn.SHROUD_COLOR>>8&255,Tn.SHROUD_COLOR&255];for(let a=0;a<e.height;a++)for(let c=0;c<e.width;c++){const l=Math.round(tx(e,c,a)*255),u=((a+An)*i+(c+An))*4;t[u]=s,t[u+1]=r,t[u+2]=o,t[u+3]=l}this.texture.needsUpdate=!0}buildForDims(e,t){this.clear(),this.mapW=e,this.mapH=t;const i=e+2*An,s=t+2*An,r=new Uint8Array(i*s*4),[o,a,c]=[Tn.SHROUD_COLOR>>16&255,Tn.SHROUD_COLOR>>8&255,Tn.SHROUD_COLOR&255];for(let p=0;p<i*s;p++)r[p*4]=o,r[p*4+1]=a,r[p*4+2]=c,r[p*4+3]=255;const l=new Pc(r,i,s,Ft);l.magFilter=Yt,l.minFilter=Yt,l.wrapS=wn,l.wrapT=wn,l.generateMipmaps=!1,l.needsUpdate=!0;const u=sx(e,t),f=[{sx:u.minX,sy:u.maxY},{sx:u.maxX,sy:u.maxY},{sx:u.maxX,sy:u.minY},{sx:u.minX,sy:u.minY}],d=[],m=[];for(const p of f){d.push(p.sx,-p.sy,Tn.SHROUD_Z);const{u:y,v:x}=ix(p.sx,p.sy,e,t);m.push(y,x)}const g=new Dt;g.setAttribute("position",new _t(d,3)),g.setAttribute("uv",new _t(m,2)),g.setIndex([0,1,2,0,2,3]);const _=new Jt({map:l,color:16777215,transparent:!0,blending:Zt,premultipliedAlpha:!1,depthWrite:!1,depthTest:!1,side:jt}),h=new xt(g,_);h.renderOrder=900,h.frustumCulled=!1,this.texelBuf=r,this.texture=l,this.geom=g,this.material=_,this.mesh=h,this.group.add(h)}clear(){this.mesh&&(this.group.remove(this.mesh),this.mesh=void 0),this.geom?.dispose(),this.geom=void 0,this.material?.dispose(),this.material=void 0,this.texture?.dispose(),this.texture=void 0,this.texelBuf=void 0,this.mapW=0,this.mapH=0}dispose(){this.clear(),this.group.clear()}}const rx=2,ox=1,Dc=2,ax=128;function cx(n){if(!(n>0))return Dc;const e=ax/2,t=Math.floor((e+n-1)/n);return t<1?1:t}const ru=.45,lx=4,ux=3,fx=1,dx=.5,hx=1.7;function px(n,e){const t=(e%65536+65536)%65536/65536*2*Math.PI,i=Math.cos(t),s=Math.sin(t),r=n[0]*i-n[1]*s,o=n[0]*s+n[1]*i,a=n[2],c=(o-r)*fx,l=-(r+o)*dx-a*hx;return{dx:c,dy:l}}function mx(n,e,t,i,s,r=Dc){const o=n.sequence,a=o?.facings??8,c=Ef(e,{facings:a,startSector:0,clockwise:!0,...s??{}});if(!o)return c<n.frameCount?c:0;const l=t?o.states.walk??o.states.ready??o.states.guard:o.states.ready??o.states.guard??o.states.walk;if(!l)return c<n.frameCount?c:0;const u=t?jv(i,r):0,f=l.count>0?l.count:1,d=(u%f+f)%f,m=l.facingStride>0?c*l.facingStride:0,g=l.start+m+d;return g>=0&&g<n.frameCount?g:0}function gx(n,e){if(e<=0)return 1;const t=n/e;return t<0?0:t>1?1:t}function _x(n){return n>Lc?[0,1,0]:n>ad?[1,1,0]:[1,0,0]}const _s=30,ou=64,au=8;function vx(n){if(!Number.isFinite(n)||n<=0)return _s;const e=n*.5;return e<_s?_s:e>ou?ou:e}function Ir(n,e,t,i){return-(n+(e.offsetY+e.h/2-t.spriteHeight/2)*i)+e.h*i/2}function fa(n,e,t,i){return n+(e.offsetX+e.w/2-t.spriteWidth/2)*i}function xx(n,e,t){const i=Math.min(e,t),s=Math.max(e,t);return n<i?i:n>s?s:n}const yx=24;function Sx(n){return n===void 0?1:(n.w+n.h)*$n/(2*yx)}function Mx(n,e,t,i,s){const r=s<0?0:s>1?1:s,o=Ir(i,n,e,t)-n.h*t/2,a=n.h*r*t,c=o-n.h*t/2+a/2,l=(n.y+n.h*(1-r))/e.color.height;return{scaleY:a,centerYUp:c,v0:l}}const od=5;function Ex(n,e,t=od){if(!(e>0)||!Number.isFinite(n)||n<=0)return 0;if(n>=e)return t;const i=Math.floor(n/e*t),s=1,r=t-1>0?t-1:1;return i<s?s:i>r?r:i}const Lc=.5,ad=.25;function pr(n){return n.shadowFrameBase??n.frameCount}function Oi(n){return n.renderScale!==void 0&&n.renderScale!==1}function bx(n,e){if(n<=1||e>Lc)return 0;const t=Math.floor(n/2);return t<n?t:n-1}function Uc(n,e,t,i){const s=new Dt,r=[-.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,.5,0],o=[n,i,t,i,t,e,n,e];return s.setAttribute("position",new _t(r,3)),s.setAttribute("uv",new _t(o,2)),s.setIndex([0,1,2,0,2,3]),s}function ps(n,e,t,i,s){const r=n.getAttribute("uv"),o=r.array;o[0]=e,o[1]=s,o[2]=i,o[3]=s,o[4]=i,o[5]=t,o[6]=e,o[7]=t,r.needsUpdate=!0}const da=16;function Tx(){const n=[0,0,0],e=[];for(let i=0;i<=da;i++){const s=i/da*Math.PI*2;n.push(Math.cos(s),Math.sin(s),0)}for(let i=1;i<=da;i++)e.push(0,i,i+1);const t=new Dt;return t.setAttribute("position",new _t(n,3)),t.setIndex(e),t}function Ax(n){let e=(n|0)>>>0;return()=>{e=e+1831565813>>>0;let t=e;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296}}function wx(n,e,t,i,s){if(i<=0||e<=0||t<=0)return[];const r=s?5:3,o=Ax(n*2654435761^(s?2654435769:461845907)),a=Math.max(12,Math.min(e,t)*(s?.42:.34)),c=[];for(let l=0;l<r;l++){const u=Math.floor(o()*i)%i,f=(o()-.5)*e*.7,d=(o()*.6-.15)*t*.6,m=.75+o()*.5;c.push({mark:u,dx:f,dy:d,size:a*m})}return c}class Cx{group=new Vn;textures;sharedQuad=new Fs(1,1);unitCircle=Tx();spritePool=[];blobPool=[];barPool=[];pipPool=[];ringPool=[];spriteCursor=0;blobCursor=0;barCursor=0;pipCursor=0;ringCursor=0;placedTick=new Map;drawList=[];liveBuildings=new Set;constructor(e){this.textures=e,this.group.renderOrder=10}acquireSprite(){let e=this.spritePool[this.spriteCursor];if(!e){const t=Uc(0,0,1,1),i=new Jt({transparent:!0,alphaTest:.01});e=new xt(t,i),this.spritePool[this.spriteCursor]=e,this.group.add(e)}return this.spriteCursor++,e.visible=!0,e}acquireBlob(){let e=this.blobPool[this.blobCursor];if(!e){const t=new Jt({transparent:!0,depthWrite:!1});e=new xt(this.unitCircle,t),this.blobPool[this.blobCursor]=e,this.group.add(e)}return this.blobCursor++,e.visible=!0,e}acquireBar(){let e=this.barPool[this.barCursor];if(!e){const t=new Jt({transparent:!0});e=new xt(this.sharedQuad,t),this.barPool[this.barCursor]=e,this.group.add(e)}return this.barCursor++,e.visible=!0,e}acquirePip(){let e=this.pipPool[this.pipCursor];if(!e){const t=new Jt({transparent:!0});e=new xt(this.sharedQuad,t),this.pipPool[this.pipCursor]=e,this.group.add(e)}return this.pipCursor++,e.visible=!0,e}acquireRing(){let e=this.ringPool[this.ringCursor];if(!e){const s=new Dt,r=[0,-12,0,24,0,0,0,12,0,-24,0,0];s.setAttribute("position",new _t(r,3)),s.setIndex([0,1,1,2,2,3,3,0]);const o=new id({color:16777215});e=new Gv(s,o),this.ringPool[this.ringCursor]=e,this.group.add(e)}return this.ringCursor++,e.visible=!0,e}sync(e,t,i,s=Yr,r=0){this.spriteCursor=0,this.blobCursor=0,this.barCursor=0,this.pipCursor=0,this.ringCursor=0;const o=e.tick?.()??0,a=this.drawList;a.length=0;const c=this.liveBuildings;c.clear();for(const u of e.entitiesInOrder()){if(u.state===rx)continue;const f=e.typeName(u.typeId);if(!f)continue;const d=t.typeInfo(f);if(!d)continue;d.isBuilding&&(c.add(u.id),this.placedTick.has(u.id)||this.placedTick.set(u.id,o));const m=d.isBuilding?d.foundation?.w??1:1,g=d.isBuilding?d.foundation?.h??1:1;rd(s,u.owner===r,u.cellX,u.cellY,m,g)&&a.push({e:u,info:d,name:f,depth:this.entityDepth(u,d)})}if(this.placedTick.size>c.size)for(const u of this.placedTick.keys())c.has(u)||this.placedTick.delete(u);a.sort((u,f)=>u.depth-f.depth);let l=11;for(const{e:u,info:f}of a)this.drawEntity(u,f,t,i,l,o,e,r),l+=1;for(let u=this.spriteCursor;u<this.spritePool.length;u++)this.spritePool[u].visible=!1;for(let u=this.blobCursor;u<this.blobPool.length;u++)this.blobPool[u].visible=!1;for(let u=this.barCursor;u<this.barPool.length;u++)this.barPool[u].visible=!1;for(let u=this.pipCursor;u<this.pipPool.length;u++)this.pipPool[u].visible=!1;for(let u=this.ringCursor;u<this.ringPool.length;u++)this.ringPool[u].visible=!1}entityDepth(e,t){if(t.isBuilding){const i=t.foundation?.w??1,s=t.foundation?.h??1;return Hi(e.cellX+i-1,e.cellY+s-1)}return Hi(e.posX/Fr,e.posY/Fr)}drawEntity(e,t,i,s,r,o,a,c){if(t.isBuilding&&t.buildup){const b=t.buildup.atlas,C=e.spawnTick??this.placedTick.get(e.id)??o,w=pr(b);if(Oi(t.atlas)){const T=Qv(o,C,w,t.buildup.ticksPerFrame);if(T.building){this.drawSprite(e,t,t.atlas,0,i,r,.5,1,T.fraction),s.has(e.id)&&this.addSelectionRing(this.buildupRingAnchor(e,t),r,t.foundation);return}}else{const T=Jv(o,C,w,t.buildup.ticksPerFrame);if(T.playing){this.drawShadow(b,T.frame,this.anchorFor(e,t),r,!1),this.drawSprite(e,t,b,T.frame,i,r,.5,1),s.has(e.id)&&this.addSelectionRing(this.buildupRingAnchor(e,t),r,t.foundation);return}}}const l=gx(e.hp,t.maxHp);let u;if(t.isBuilding)u=bx(pr(t.atlas),l);else if(t.atlas.sequence){const b=t.moveLeptonsPerTick!==void 0?cx(t.moveLeptonsPerTick):Dc;u=mx(t.atlas,e.facing,e.state===ox,o,t.facingLayout,b)}else u=Oh(e.facing,t.facingLayout,t.atlas.frameCount);const f=t.atlas.frames[u]??t.atlas.frames[0];if(!f||f.w===0||f.h===0)return;const d=this.anchorFor(e,t);if(this.drawShadow(t.atlas,u,d,r,!t.isBuilding),this.drawSprite(e,t,t.atlas,u,i,r,.5,1),t.isBuilding&&t.idleAnim&&!Oi(t.atlas)){const b=t.idleAnim.atlas,C=pr(b),w=Zv(o,C,t.idleAnim.ticksPerFrame);this.drawSprite(e,t,b,w,i,r,.52,1)}const m=t.atlas.renderScale??1,_={sx:Oi(t.atlas)?fa(d.sx,f,t.atlas,m):d.sx,sy:d.sy};t.isBuilding&&pr(t.atlas)<=1&&l<=Lc&&this.drawDamageDecals(e,t,i,_,l,r),t.atlas.turret&&this.drawTurret(e,t,t.atlas.turret,d,i,r),s.has(e.id)&&this.addSelectionRing(_,r,t.isBuilding?t.foundation:void 0);const h=s.has(e.id),p=t.isBuilding||Oi(t.atlas)?f:t.atlas.frames[0]??f,y=vx(p.w*m),x=Ir(d.sy,p,t.atlas,m);if((l<1||h)&&this.addHpBar(_,x,l,r,y),h&&e.owner===c&&t.isHarvester&&a.harvesterCargo){const b=a.harvesterCargo(e.id);b!==void 0&&this.addCargoPips(_,x,b,t.harvesterCapacity??0,r,y)}}drawDamageDecals(e,t,i,s,r,o){const a=i.damageDecals;if(!a||a.markCount<=0)return;const c=t.atlas.frames[0];if(!c)return;const l=t.atlas.renderScale??1,u=c.w*l,f=c.h*l,d=Ir(s.sy,c,t.atlas,l),m=d-f/2,g=r<ad,_=wx(e.id,u,f,a.markCount,g);if(_.length===0)return;const h=this.textures.spriteColor(a.atlas),p=a.atlas.color.width,y=a.atlas.color.height,x=Math.max(1,Math.ceil(Math.sqrt(a.markCount))),b=Math.max(1,Math.ceil(a.markCount/x)),C=p/x,w=y/b;for(const T of _){const R=T.mark%x,$=Math.floor(T.mark/x)%b,v=R*C/p,M=(R+1)*C/p,G=$*w/y,P=($+1)*w/y,O=this.acquireSprite();ps(O.geometry,v,G,M,P);const B=O.material;B.map=h,B.color.setHex(16777215),B.opacity=1,B.depthWrite=!1,B.blending=Zt,B.needsUpdate=!0,O.scale.set(T.size,T.size,1),O.rotation.z=0;const F=s.sx+T.dx,W=xx(m+f*.45-T.dy,d-f,d);O.position.set(F,W,o*1e-4+.52),O.renderOrder=o+1}}anchorFor(e,t){if(t.isBuilding){const i=t.foundation?.w??1,s=t.foundation?.h??1;return Gn(e.cellX+(i-1)/2,e.cellY+(s-1)/2,0)}return Fi(e.posX,e.posY,0)}buildupRingAnchor(e,t){const i=this.anchorFor(e,t),s=t.atlas.frames[0];if(!Oi(t.atlas)||!s)return i;const r=t.atlas.renderScale??1;return{sx:fa(i.sx,s,t.atlas,r),sy:i.sy}}drawSprite(e,t,i,s,r,o,a,c,l=1){const u=i.frames[s]??i.frames[0];if(!u||u.w===0||u.h===0)return;const f=this.anchorFor(e,t),d=r.houseColor(e.owner),m=this.textures.spriteTinted(i,e.owner,d),g=i.color.width,_=i.color.height,h=i.renderScale??1,p=l>=1?void 0:Mx(u,i,h,f.sy,l),y=u.x/g,x=(u.x+u.w)/g,b=p?p.v0:u.y/_,C=(u.y+u.h)/_,w=this.acquireSprite();ps(w.geometry,y,b,x,C);const T=w.material;T.map=m,T.color.setHex(16777215),T.opacity=c,T.depthWrite=!0,T.blending=Zt,T.needsUpdate=!0,w.scale.set(u.w*h,p?p.scaleY:u.h*h,1),w.rotation.z=0;const R=i.spriteWidth/2*h,$=(u.offsetX+u.w/2)*h,v=f.sx+($-R),M=p?p.centerYUp:Ir(f.sy,u,i,h)-u.h*h/2;w.position.set(v,M,o*1e-4+a),w.renderOrder=o}drawTurret(e,t,i,s,r,o){const a=Mf(e.turretFacing,ba.facings),c=i.frames[a]??i.frames[0];if(!c||c.w===0||c.h===0)return;const{dx:l,dy:u}=px(i.pivot,e.facing),f=r.houseColor(e.owner),d={name:`${t.atlas.name}#tur`,color:i.color,...i.remap?{remap:i.remap}:{}},m=this.textures.spriteTinted(d,e.owner,f),g=i.color.width,_=i.color.height,h=c.x/g,p=(c.x+c.w)/g,y=c.y/_,x=(c.y+c.h)/_,b=this.acquireSprite();ps(b.geometry,h,y,p,x);const C=b.material;C.map=m,C.color.setHex(16777215),C.opacity=1,C.depthWrite=!0,C.blending=Zt,C.needsUpdate=!0,b.scale.set(c.w,c.h,1),b.rotation.z=0;const w=i.spriteWidth/2,T=i.spriteHeight/2,R=c.offsetX+c.w/2,$=c.offsetY+c.h/2,v=s.sx+l+(R-w),M=s.sy+u+($-T);b.position.set(v,-M,o*1e-4+.55),b.renderOrder=o+1}drawShadow(e,t,i,s,r=!0){const o=e.shadowFrameBase;if(o!==void 0&&t<o){const a=t+o,c=e.frames[a];if(c&&c.w>0&&c.h>0){this.drawShadowFrame(e,c,i,s);return}}r&&this.drawBlobShadow(e,t,i,s)}drawShadowFrame(e,t,i,s){const r=e.color.width,o=e.color.height,a=t.x/r,c=(t.x+t.w)/r,l=t.y/o,u=(t.y+t.h)/o,f=this.textures.spriteColor(e),d=this.acquireSprite();ps(d.geometry,a,l,c,u);const m=d.material;m.map=f,m.color.setHex(0),m.opacity=ru,m.depthWrite=!1,m.blending=Zt,m.needsUpdate=!0,d.scale.set(t.w,t.h,1),d.rotation.z=0;const g=e.spriteWidth/2,_=e.spriteHeight/2,h=i.sx+(t.offsetX+t.w/2-g),p=i.sy+(t.offsetY+t.h/2-_);d.position.set(h,-p,s*1e-4+.25),d.renderOrder=s}drawBlobShadow(e,t,i,s){const r=e.frames[t]??e.frames[0];if(!r||r.w===0)return;const o=e.frames[0]??r,a=Math.max(6,o.w*(e.renderScale??1)*.42),c=Math.max(3,a*.5),l=this.acquireBlob(),u=l.material;u.color.setHex(0),u.opacity=ru*.7,u.depthWrite=!1,l.scale.set(a,c,1);const f=Oi(e)?fa(i.sx,r,e,e.renderScale??1):i.sx;l.position.set(f+lx,-(i.sy+ux),s*1e-4+.25),l.renderOrder=s}addSelectionRing(e,t,i){const s=this.acquireRing(),r=Sx(i);s.scale.set(r,r,1),s.position.set(e.sx,-e.sy,t*1e-4+.4),s.renderOrder=t}addHpBar(e,t,i,s,r=_s){const a=t+au,c=this.acquireBar(),l=c.material;l.color.setHex(2105376),l.opacity=.7,c.scale.set(r,4,1),c.position.set(e.sx,a,s*1e-4+.6),c.renderOrder=s+1;const[u,f,d]=_x(i),m=this.acquireBar(),g=m.material;g.color.setRGB(u,f,d),g.opacity=1;const _=r*i;m.scale.set(_,4,1),m.position.set(e.sx-(r-_)/2,a,s*1e-4+.61),m.renderOrder=s+2}addCargoPips(e,t,i,s,r,o=_s){const l=od,u=(o-1*(l-1))/l,f=Ex(i,s,l),d=t+au-(4/2+3/2+1),m=e.sx-o/2+u/2;for(let g=0;g<l;g++){const _=this.acquirePip(),h=_.material;g<f?(h.color.setHex(16760906),h.opacity=1):(h.color.setHex(2240832),h.opacity=.8),_.scale.set(u,3,1),_.position.set(m+g*(u+1),d,r*1e-4+.62),_.renderOrder=r+3}}dispose(){for(const e of this.spritePool)e.geometry.dispose(),e.material.dispose();for(const e of this.blobPool)e.material.dispose();for(const e of this.barPool)e.material.dispose();for(const e of this.pipPool)e.material.dispose();for(const e of this.ringPool)e.geometry.dispose(),e.material.dispose();this.spritePool.length=0,this.blobPool.length=0,this.barPool.length=0,this.pipPool.length=0,this.ringPool.length=0,this.sharedQuad.dispose(),this.unitCircle.dispose(),this.group.clear()}}function Rx(n,e){const t=new Vn;t.renderOrder=5;const i=[],s=[...n].sort((r,o)=>Hi(r.cellX,r.cellY)-Hi(o.cellX,o.cellY));for(const r of s){const o=r.atlas.frames[0];if(!o||o.w===0||o.h===0)continue;const a=r.heightLevel??0,c=Gn(r.cellX,r.cellY,a),l=Hi(r.cellX,r.cellY),u=r.atlas.color.width,f=r.atlas.color.height,d=o.x/u,m=(o.x+o.w)/u,g=o.y/f,_=(o.y+o.h)/f,h=Uc(d,g,m,_),p=e.spriteColor(r.atlas),y=new Jt({map:p,transparent:!0,alphaTest:.01}),x=new xt(h,y);x.scale.set(o.w,o.h,1);const b=r.atlas.spriteWidth/2,C=r.atlas.spriteHeight/2,w=o.offsetX+o.w/2,T=o.offsetY+o.h/2,R=c.sx+(w-b),$=c.sy+(T-C);x.position.set(R,-$,l*.001+4e-4),x.renderOrder=5,t.add(x),i.push(x)}return{group:t,dispose(){for(const r of i)r.geometry.dispose(),r.material.dispose();t.clear()}}}function Ix(n,e,t){const i=n.msPerFrame>0?n.msPerFrame:1,s=t-e;if(s<0)return 0;const r=Math.floor(s/i);return r>=n.frameCount?-1:r}function Px(n,e,t){if(e<=0)return 1;const i=(t-n)/e;return i<0?0:i>1?1:i}function Dx(n,e,t){return t-n>=e}function cu(n,e){const t=n/65536*Math.PI*2,i=Math.sin(t),s=-Math.cos(t),r=(i-s)*.5*e,o=(i+s)*.25*e;return{dx:r,dy:o}}function lu(n,e,t,i,s){return{hx:n+(t-n)*s,hy:e+(i-e)*s}}const uu=10,mr=.6,Lx=2.5;class Ux{pool=[];maxLive;constructor(e=512){this.maxLive=e>0?e:512}get count(){return this.pool.length}push(e){this.pool.push(e),this.pool.length>this.maxLive&&this.pool.shift()}spawnFlash(e,t,i,s,r){if(!e)return;const o=Fi(t,i),a=cu(s,uu);this.push({kind:"flash",sx:o.sx+a.dx,sy:o.sy+a.dy,sx2:0,sy2:0,startMs:r,lifeMs:e.frameCount*e.msPerFrame,art:e,scale:1,color:16777215})}spawnTracer(e,t,i,s,r,o,a,c){if(e===i&&t===s)return;const l=Fi(e,t),u=Fi(i,s),f=cu(r,uu);this.push({kind:"tracer",sx:l.sx+f.dx,sy:l.sy+f.dy,sx2:u.sx,sy2:u.sy,startMs:c,lifeMs:o>0?o:1,scale:1,color:a})}spawnExplosion(e,t,i,s,r,o){if(!t)return;const a=Fi(i,s);this.push({kind:e,sx:a.sx,sy:a.sy,sx2:0,sy2:0,startMs:o,lifeMs:t.frameCount*t.msPerFrame,art:t,scale:r>0?r:1,color:16777215})}advance(e){let t=0;for(let i=0;i<this.pool.length;i++){const s=this.pool[i];Dx(s.startMs,s.lifeMs,e)||(this.pool[t++]=s)}this.pool.length=t}live(){return this.pool}clear(){this.pool.length=0}}const fu=5e3;class Nx{group=new Vn;textures;tracerQuad=Ox();spritePool=[];tracerPool=[];spriteCursor=0;tracerCursor=0;constructor(e){this.textures=e,this.group.renderOrder=fu}sync(e,t){this.spriteCursor=0,this.tracerCursor=0;let i=fu+1;for(const s of e.live())s.kind==="tracer"?this.drawTracer(s,t,i):s.art&&this.drawSprite(s,t,i),i+=1;for(let s=this.spriteCursor;s<this.spritePool.length;s++)this.spritePool[s].visible=!1;for(let s=this.tracerCursor;s<this.tracerPool.length;s++)this.tracerPool[s].visible=!1}acquireSprite(){let e=this.spritePool[this.spriteCursor];if(!e){const t=Uc(0,0,1,1),i=new Jt({transparent:!0,alphaTest:.01,depthWrite:!1});e=new xt(t,i),this.spritePool[this.spriteCursor]=e,this.group.add(e)}return this.spriteCursor++,e.visible=!0,e}acquireTracer(){let e=this.tracerPool[this.tracerCursor];if(!e){const t=new Jt({transparent:!0,depthWrite:!1,blending:Br});e=new xt(this.tracerQuad,t),this.tracerPool[this.tracerCursor]=e,this.group.add(e)}return this.tracerCursor++,e.visible=!0,e}drawSprite(e,t,i){const s=e.art,r=Ix(s,e.startMs,t);if(r<0)return;const o=s.atlas.frames[r]??s.atlas.frames[0];if(!o||o.w===0||o.h===0)return;const a=s.atlas.color.width,c=s.atlas.color.height,l=o.x/a,u=(o.x+o.w)/a,f=o.y/c,d=(o.y+o.h)/c,m=this.textures.spriteColor(s.atlas),g=e.kind==="flash",_=this.acquireSprite();ps(_.geometry,l,f,u,d);const h=_.material;h.map=m,h.opacity=1,h.blending=g?Br:Zt,h.needsUpdate=!0,_.scale.set(o.w*e.scale,o.h*e.scale,1),_.rotation.z=0;const p=s.atlas.spriteWidth/2,y=s.atlas.spriteHeight/2,x=o.offsetX+o.w/2,b=o.offsetY+o.h/2,C=e.sx+(x-p)*e.scale,w=e.sy+(b-y)*e.scale;_.position.set(C,-w,5),_.renderOrder=i}drawTracer(e,t,i){const s=Px(e.startMs,e.lifeMs,t),r=s/mr,o=r<1?r:1,a=Math.max(0,o-.25),c=lu(e.sx,e.sy,e.sx2,e.sy2,o),l=lu(e.sx,e.sy,e.sx2,e.sy2,a),u=s<mr?1:1-(s-mr)/(1-mr),f=l.hx,d=-l.hy,m=c.hx,g=-c.hy,_=m-f,h=g-d,p=Math.hypot(_,h);if(p<.01)return;const y=Math.atan2(h,_),x=this.acquireTracer(),b=x.material;b.color.setHex(e.color),b.opacity=u<0?0:u,x.scale.set(p,Lx,1),x.rotation.z=y,x.position.set(f,d,6),x.renderOrder=i}dispose(){for(const e of this.spritePool)e.geometry.dispose(),e.material.dispose();for(const e of this.tracerPool)e.material.dispose();this.spritePool.length=0,this.tracerPool.length=0,this.tracerQuad.dispose(),this.group.clear()}}function Ox(){const n=new Dt,e=[0,-.5,0,1,-.5,0,1,.5,0,0,.5,0];return n.setAttribute("position",new _t(e,3)),n.setIndex([0,1,2,0,2,3]),n}const dc=.5,hc=3;function Fx(n){return`${n.enabled?1:0}:${n.width}x${n.height}:${n.version??-1}`}const du=26;function Bx(n,e,t,i,s=Yr,r=0){let o,a=du*du,c,l=-1/0;for(const u of n.entitiesInOrder()){if(u.state===2)continue;const f=n.typeName(u.typeId),d=f!==void 0?i(f):void 0,m=d?.isBuilding?d.foundation?.w??1:1,g=d?.isBuilding?d.foundation?.h??1:1;if(!rd(s,u.owner===r,u.cellX,u.cellY,m,g))continue;if(d?.isBuilding){const x=d.foundation?.w??1,b=d.foundation?.h??1;if(e.x>=u.cellX&&e.x<u.cellX+x&&e.y>=u.cellY&&e.y<u.cellY+b){const C=u.cellX+u.cellY;C>=l&&(l=C,c=u.id)}continue}const _=Fi(u.posX,u.posY),h=_.sx-t.sx,p=_.sy-t.sy,y=h*h+p*p;y<=a&&(a=y,o=u.id)}return o??c}const hu=.25,kx=0;function Hx(n){const e=Math.round(n/hu)*hu;return Math.min(hc,Math.max(dc,e))}const pu=30,zx=15,Gx=240;function Vx(n,e,t,i,s=Gx){const r=-(e-1)*pu-s,o=(n-1)*pu+s,a=-s,c=(n-1+e-1)*zx+s;return{sx:mu(t,r,o),sy:mu(i,a,c)}}function mu(n,e,t){return e>t?(e+t)/2+0:Math.min(t,Math.max(e,n))+0}function Wx(n,e,t,i,s){return{dx:(e-i)/2/s,dy:(n-t)/2/s}}function gu(n){return!n||!Number.isFinite(n)||n<=0?1:Math.min(n,3)}function Xx(n,e){const t=new kv({canvas:n,antialias:!1,alpha:!0,preserveDrawingBuffer:!0}),i=kx;t.setClearColor(i,1);const s=gu(typeof window<"u"?Math.min(2,window.devicePixelRatio,Math.sqrt(26e5/(innerWidth*innerHeight))):void 0);t.setPixelRatio(s);let r=n.clientWidth||n.width||1,o=n.clientHeight||n.height||1;t.setSize(r,o,!1);const a=new Hv;a.background=new et(i);const c=new Yv;let l=1,u=0,f=0,d=0,m=0;const g=new Zf(-r/2,r/2,o/2,-o/2,-1e3,1e3);g.position.set(0,0,100),g.lookAt(0,0,0),a.add(g);const _=Kv(e.map,e.terrain,c);a.add(_.floor),_.ore&&a.add(_.ore);const h=e.props&&e.props.length>0?Rx(e.props,c):void 0;h&&a.add(h.group);const p=new Cx(c);a.add(p.group);const y=new Ux,x=new Nx(c);a.add(x.group);const b=e.effects??{},C=new Tn;a.add(C.group);let w="",T=Yr,R=0;const $={typeInfo:e.typeInfo,houseColor:P=>e.houseColor(P),...e.damageDecals?{damageDecals:e.damageDecals}:{}};function v(){const P=r/2/l,O=o/2/l;g.left=-P,g.right=P,g.top=O,g.bottom=-O,g.updateProjectionMatrix()}v();function M(){const P=Vx(e.map.width,e.map.height,g.position.x,-g.position.y);g.position.x=P.sx,g.position.y=-P.sy,g.updateMatrixWorld()}function G(P,O){const B=P/r*2-1,F=-(O/o*2-1),W=new z(B,F,0).unproject(g);return{sx:W.x,sy:-W.y}}return{render(P,O){const B={has:ne=>O.selected.has(ne)},F=O.fog??Yr,W=O.localPlayer??0;T=F,R=W,p.sync(P,$,B,F,W);const N=Fx(F);N!==w&&(C.sync(F),w=N);const J=typeof performance<"u"?performance.now():Date.now();y.advance(J),x.sync(y,J);const se=P.oreGrid?.();se&&_.updateOre(se),t.render(a,g)},effects:y,effectArt:b,pickCell(P,O){const B=G(P,O);return Nh(B.sx,B.sy)},pickEntity(P,O,B){const F=this.pickCell(O,B),W=G(O,B);return Bx(P,F,W,$.typeInfo,T,R)},panBy(P,O){const B=g.position.x,F=g.position.y;return g.position.x+=P/l,g.position.y-=O/l,M(),{dx:(g.position.x-B)*l,dy:-(g.position.y-F)*l}},zoom(P){l=Math.min(hc,Math.max(dc,l*P)),v(),M()},zoomStep(P,O,B,F=!1){const W=O!==void 0&&B!==void 0?G(O,B):void 0;if(l=F?Math.min(hc,Math.max(dc,l+P)):Hx(l+P),v(),W){const N=G(O,B);g.position.x+=W.sx-N.sx,g.position.y-=W.sy-N.sy}M()},zoomLevel(){return l},setViewInset(P,O,B,F){u=P,f=O,d=B,m=F},centerOnCell(P,O){const B=(P-O)*30,F=(P+O)*15;g.position.x=B,g.position.y=-F;const W=Wx(u,f,d,m,l);g.position.x+=W.dx,g.position.y+=W.dy,M()},cellToClient(P,O){const B=(P-O)*30,F=(P+O)*15,W=new z(B,-F,0).project(g),N=(W.x+1)/2*r,J=(1-W.y)/2*o;return{px:N,py:J}},resize(P,O){r=Math.max(1,P),o=Math.max(1,O);const B=gu(typeof window<"u"?Math.min(2,window.devicePixelRatio,Math.sqrt(26e5/(innerWidth*innerHeight))):void 0);t.getPixelRatio()!==B&&t.setPixelRatio(B),t.setSize(r,o,!1),v()},dispose(){p.dispose(),x.dispose(),C.dispose(),h?.dispose(),_.dispose(),c.dispose(),t.dispose()}}}(()=>{const n=new Uint32Array(256);for(let e=0;e<256;e++){let t=e>>>0;for(let i=0;i<8;i++)t=t&1?(3988292384^t>>>1)>>>0:t>>>1;n[e]=t>>>0}return n})();function Yx(n){switch(n.trim().toLowerCase()){case"yes":case"true":case"1":case"on":return!0;case"no":case"false":case"0":case"off":return!1;default:return}}class $x{data;constructor(e){this.data=e}get name(){return this.data.name}has(e){return this.data.values.has(e.trim().toLowerCase())}getString(e,t=""){return this.data.values.get(e.trim().toLowerCase())??t}getBool(e,t=!1){const i=this.data.values.get(e.trim().toLowerCase());return i===void 0?t:Yx(i)??t}getInt(e,t=0){const i=this.data.values.get(e.trim().toLowerCase());if(i===void 0)return t;const s=/^[+-]?\d+/.exec(i.trim());if(!s)return t;const r=Number.parseInt(s[0],10);return Number.isNaN(r)?t:r}getNumberRaw(e,t=""){return this.getString(e,t)}getList(e,t=[]){const i=this.data.values.get(e.trim().toLowerCase());if(i===void 0)return[...t];const s=i.trim();return s===""?[...t]:s.split(",").map(o=>o.trim()).filter(o=>o!=="")}get entries(){return this.data.entries}get size(){return this.data.values.size}}class $r{sections=new Map;order=[];constructor(e,t){this.sections=e,this.order=t}static parse(e){const t=typeof e=="string"?e:jx(e);return $r.parseText(t)}static parseText(e){const t=e.charCodeAt(0)===65279?e.slice(1):e,i=new Map,s=[];let r;const o=t.split(`
`);for(let c of o){const l=qx(c);l>=0&&(c=c.slice(0,l));const u=c.indexOf("["),f=c.indexOf("]"),d=c.indexOf("=");if(u!==-1&&f!==-1&&u<f&&(d===-1||d>u)){const m=c.slice(u+1,f).trim(),g=m.toLowerCase();let _=i.get(g);_||(_={name:m,values:new Map,keyCase:new Map,entries:[]},i.set(g,_),s.push(g)),r=_}else if(d!==-1&&r){const m=c.slice(0,d).trim(),g=c.slice(d+1).trim(),_=m.toLowerCase();r.values.set(_,g),r.keyCase.has(_)||r.keyCase.set(_,m),r.entries.push({key:m,value:g})}}const a=new Map;for(const[c,l]of i)a.set(c,{name:l.name,values:l.values,keyCase:l.keyCase,entries:l.entries});return new $r(a,s)}hasSection(e){return this.sections.has(e.trim().toLowerCase())}getSection(e){const t=this.sections.get(e.trim().toLowerCase());return t?new $x(t):void 0}sectionNames(){return this.order.map(e=>{const t=this.sections.get(e);return t?t.name:e})}get sectionCount(){return this.sections.size}readRegistry(e){const t=this.sections.get(e.trim().toLowerCase());return t?t.entries.map(i=>i.value):[]}}function qx(n){for(let e=0;e<n.length;e++){const t=n.charCodeAt(e);if(t===59||t===13||t===10)return e}return-1}const Kx=[8364,129,8218,402,8222,8230,8224,8225,710,8240,352,8249,338,141,381,143,144,8216,8217,8220,8221,8226,8211,8212,732,8482,353,8250,339,157,382,376];function jx(n){let e=0;n.length>=3&&n[0]===239&&n[1]===187&&n[2]===191&&(e=3);const t=new Array(n.length-e);for(let i=e;i<n.length;i++){const s=n[i];t[i-e]=String.fromCharCode(s>=128&&s<=159?Kx[s-128]:s)}return t.join("")}function Zx(n){return $r.parse(n)}var _u;(function(n){n[n.None=0]="None",n[n.Uncompressed=1]="Uncompressed",n[n.RleZero=2]="RleZero",n[n.RleZeroRows=3]="RleZeroRows"})(_u||(_u={}));var vu;(function(n){n[n.EnglishUS=0]="EnglishUS",n[n.EnglishUK=1]="EnglishUK",n[n.German=2]="German",n[n.French=3]="French",n[n.Spanish=4]="Spanish",n[n.Italian=5]="Italian",n[n.Japanese=6]="Japanese",n[n.Jabberwockie=7]="Jabberwockie",n[n.Korean=8]="Korean",n[n.Chinese=9]="Chinese",n[n.Unknown=10]="Unknown"})(vu||(vu={}));new TextDecoder("utf-16le");new TextDecoder("latin1");const Jx=16;1n<<BigInt(Jx);class ha{m=new Map;set(e,t){this.m.set(e.toLowerCase(),t)}get(e){return this.m.get(e.toLowerCase())}has(e){return this.m.has(e.toLowerCase())}values(){return this.m.values()}get size(){return this.m.size}}function pa(n){const e=n.trim().toLowerCase();return e===""||e==="none"||e==="<none>"}class Nc{taskForces;scripts;teamTypes;diagnostics;constructor(e,t,i,s){this.taskForces=e,this.scripts=t,this.teamTypes=i,this.diagnostics=s}getTaskForce(e){return this.taskForces.get(e)}getScript(e){return this.scripts.get(e)}getTeamType(e){return this.teamTypes.get(e)}allTaskForces(){return[...this.taskForces.values()]}allScripts(){return[...this.scripts.values()]}allTeamTypes(){return[...this.teamTypes.values()]}get taskForceCount(){return this.taskForces.size}get scriptCount(){return this.scripts.size}get teamTypeCount(){return this.teamTypes.size}resolveTeam(e){const t=this.teamTypes.get(e);if(!t)return;const i=t.taskForce?this.taskForces.get(t.taskForce):void 0,s=t.script?this.scripts.get(t.script):void 0,r={team:t};return i&&(r.taskForce=i),s&&(r.script=s),r}static build(e){const t=[],i=new ha;for(const o of e.readRegistry("TaskForces")){const a=e.getSection(o);if(!a){t.push({kind:"missing-section",from:"TaskForces",ref:o,message:`[TaskForces] registers '${o}' but no [${o}] section exists.`});continue}i.set(o,ey(o,a,t))}const s=new ha;for(const o of e.readRegistry("ScriptTypes")){const a=e.getSection(o);if(!a){t.push({kind:"missing-section",from:"ScriptTypes",ref:o,message:`[ScriptTypes] registers '${o}' but no [${o}] section exists.`});continue}s.set(o,ty(o,a,t))}const r=new ha;for(const o of e.readRegistry("TeamTypes")){const a=e.getSection(o);if(!a){t.push({kind:"missing-section",from:"TeamTypes",ref:o,message:`[TeamTypes] registers '${o}' but no [${o}] section exists.`});continue}const c=ny(o,a);r.set(o,c),c.taskForce&&!i.has(c.taskForce)&&t.push({kind:"unknown-taskforce",from:o,ref:c.taskForce,message:`TeamType '${o}' references undefined TaskForce '${c.taskForce}'.`}),c.script&&!s.has(c.script)&&t.push({kind:"unknown-script",from:o,ref:c.script,message:`TeamType '${o}' references undefined Script '${c.script}'.`})}return new Nc(i,s,r,t)}}function Qx(n,e){const t=new Set;for(const r of e)t.add(r.toUpperCase());const i=[],s=[];for(const r of n.allTaskForces()){if(r.units.length===0){s.push({kind:"dropped-taskforce",from:r.id,ref:"",message:`TaskForce '${r.id}' (${r.name}) has no members; dropped.`});continue}const o=r.units.find(a=>!t.has(a.typeId.toUpperCase()));if(o){s.push({kind:"dropped-taskforce",from:r.id,ref:o.typeId,message:`TaskForce '${r.id}' (${r.name}) needs '${o.typeId}', outside the slice; dropped.`});continue}i.push(r)}return{usable:i,dropped:s}}function cd(n,e,t){const i=[];for(const s of e.entries){if(!/^\d+$/.test(s.key))continue;const r=s.value.indexOf(",");if(r<0){t.push({kind:"malformed-entry",from:n,ref:s.value,message:`Section '${n}' line '${s.key}=${s.value}' is not a 'a,b' pair; skipped.`});continue}i.push({a:s.value.slice(0,r).trim(),b:s.value.slice(r+1).trim()})}return i}function pc(n,e){const t=/^[+-]?\d+/.exec(n.trim());if(!t)return e;const i=Number.parseInt(t[0],10);return Number.isNaN(i)?e:i}function ey(n,e,t){const i=[];for(const{a:s,b:r}of cd(n,e,t)){const o=pc(s,0),a=r.trim();if(a===""){t.push({kind:"malformed-entry",from:n,ref:`${s},${r}`,message:`TaskForce '${n}' member '${s},${r}' has no TechnoType; skipped.`});continue}i.push({count:o,typeId:a})}return{id:n,name:e.getString("Name").trim(),units:i,group:e.getInt("Group",-1)}}function ty(n,e,t){const i=[];for(const{a:s,b:r}of cd(n,e,t))i.push({action:pc(s,0),arg:pc(r,0)});return{id:n,name:e.getString("Name").trim(),actions:i}}function ny(n,e){const t=e.getString("TaskForce").trim(),i=e.getString("Script").trim(),s=e.getString("House").trim();return{id:n,name:e.getString("Name").trim(),taskForce:pa(t)?"":t,script:pa(i)?"":i,priority:e.getInt("Priority",0),max:e.getInt("Max",0),techLevel:e.getInt("TechLevel",0),isBaseDefense:e.getBool("IsBaseDefense",!1),...pa(s)?{}:{house:s}}}const ln=(1n<<64n)-1n,gr=(1n<<32n)-1n,iy=6364136223846793005n;function xu(n){return BigInt(Math.trunc(n))&ln}class ki{stateVal;incVal;constructor(e,t){this.stateVal=e&ln,this.incVal=(t|1n)&ln}static create(e,t=0){const i=(xu(t)<<1n|1n)&ln,s=new ki(0n,i);return s.stepState(),s.stateVal=s.stateVal+xu(e)&ln,s.stepState(),s}static fromState(e){if(e.kind!=="pcg32")throw new TypeError(`Pcg32.fromState: unsupported kind ${String(e.kind)}`);return new ki(BigInt(e.state)&ln,BigInt(e.inc)&ln)}stepState(){this.stateVal=this.stateVal*iy+this.incVal&ln}nextU32(){const e=this.stateVal;this.stepState();const t=(e>>18n^e)>>27n&gr,i=Number(e>>59n)&31,s=(t>>BigInt(i)|t<<BigInt(-i&31))&gr;return Number(s)}nextInt(e,t){const i=e|0,s=t|0,r=s-i;if(r<=0)throw new RangeError(`nextInt: empty range [${i}, ${s})`);const o=BigInt(r),a=gr+1n-(gr+1n)%o;let c;do c=BigInt(this.nextU32());while(c>=a);return i+Number(c%o)}fork(e){const t=this.nextU32();return ki.create(t,e)}serialize(){return{kind:"pcg32",state:this.stateVal.toString(),inc:this.incVal.toString()}}deserialize(e){if(e.kind!=="pcg32")throw new TypeError(`deserialize: unsupported kind ${String(e.kind)}`);this.stateVal=BigInt(e.state)&ln,this.incVal=BigInt(e.inc)&ln}clone(){return new ki(this.stateVal,this.incVal)}}function ld(n,e=0){return ki.create(n,e)}const sy=-2128831035,ry=16777619;class Oc{h;constructor(e){this.h=e|0}static create(){return new Oc(sy)}writeByte(e){return this.h^=e&255,this.h=Math.imul(this.h,ry),this}writeI32(e){const t=e|0;return this.writeByte(t&255),this.writeByte(t>>>8&255),this.writeByte(t>>>16&255),this.writeByte(t>>>24&255),this}writeU32(e){return this.writeI32(e|0)}writeFx(e){return this.writeI32(e)}writeStr(e){for(let t=0;t<e.length;t++)this.writeByte(e.charCodeAt(t)&255);return this.writeU32(e.length),this}digest(){return this.h>>>0}}function yu(n){const e=[];for(const t of n.keys())e.push(t);return e.sort((t,i)=>t-i),e}class oy{live=new Map;order=[];dead=0;get size(){return this.live.size}has(e){return this.live.has(e)}get(e){return this.live.get(e)?.value}set(e,t){const i=this.live.get(e);if(i!==void 0)return i.value=t,this;const s={id:e,value:t,dead:!1};return this.order.push(s),this.live.set(e,s),this}delete(e){const t=this.live.get(e);return t===void 0?!1:(t.dead=!0,this.live.delete(e),this.dead++,this.dead>this.order.length>>1&&this.compact(),!0)}clear(){this.live.clear(),this.order=[],this.dead=0}compact(){const e=[];for(let t=0;t<this.order.length;t++){const i=this.order[t];i.dead||e.push(i)}this.order=e,this.dead=0}*[Symbol.iterator](){for(let e=0;e<this.order.length;e++){const t=this.order[e];t.dead||(yield[t.id,t.value])}}*ids(){for(const[e]of this)yield e}*valuesInOrder(){for(const[,e]of this)yield e}entries(){return[...this]}}const oe=256,pi=65536,ay=0,Su=16384,Mu=32768,Eu=49152;function Ms(n){return n|0}function ud(n){const e=oe>>1;return{x:Ms(n.x*oe+e),y:Ms(n.y*oe+e)}}function an(n){return{x:bu(n.x,oe),y:bu(n.y,oe)}}function bu(n,e){const t=Math.trunc(n/e),i=n-t*e;return i!==0&&i<0!=e<0?t-1:t}function cy(n,e){const t=n%e;return t<0?t+e:t}function Zi(n){return cy(Ms(n),pi)}function fd(n,e){return Zi(n+e)}function Fc(n,e){let t=Zi(e)-Zi(n);return t>pi>>1&&(t-=pi),t<-32768&&(t+=pi),t}function dd(n,e){const t=Ms(n),i=Ms(e);if(t===0&&i===0)return ay;const s=t<0?-t:t,r=i<0?-i:i,o=pi>>3,a=s>=r?s:r,l=((s>=r?r:s)*o+(a>>1))/a|0;let u;return s>=r?t>=0?u=i<0?Su-l:Su+l:u=i<0?Eu+l:Eu-l:i<0?u=t>=0?l:pi-l:u=t>=0?Mu-l:Mu+l,Zi(u)}function Bs(n,e){const t=n.x-e.x,i=n.y-e.y;return t*t+i*i}const Tu=11;function vt(n){return n.toUpperCase()}function st(n,e){return n.buildings.get(vt(e))}function Ye(n,e){return n.units.get(vt(e))}function Au(n,e){return e===""?void 0:n.weapons.get(vt(e))}function ly(n,e){return e===""?void 0:n.warheads.get(vt(e))}function wu(n,e){return Au(n,e.primaryWeapon)??Au(n,e.secondaryWeapon)}const Ji=0,hd=1,Bc=2;function kc(n,e){return Math.trunc(n*e/65536)}function qr(n,e,t){return n>=Bc?e||t:n>=hd?e:!1}function pd(n,e,t,i){if(e<=Ji||i===void 0||!qr(e,i.vetHasFaster,i.eliteHasFaster))return t;const s=n.general.veteranSpeedFx;if(s<=0)return t;const r=kc(t,s);return r<t?t:r<1?1:r}const uy={general:{buildSpeedFx:0,refundPercent:0,growthRateFx:0,tiberiumGrows:!1,oreValuePerBail:0,baseUnit:"",harvesterUnit:"",veteranRatioFx:0,veteranCombatFx:0,veteranSpeedFx:0,veteranArmorFx:0,veteranRofFx:0,lowPowerPenaltyModifierFx:0,minLowPowerProductionSpeedFx:65536,maxLowPowerProductionSpeedFx:65536,multipleFactoryFx:65536},buildings:new Map,units:new Map,weapons:new Map,warheads:new Map,projectiles:new Map};var In;(function(n){n[n.Clear=0]="Clear",n[n.Blocked=1]="Blocked",n[n.Water=2]="Water"})(In||(In={}));var ge;(function(n){n[n.Idle=0]="Idle",n[n.Moving=1]="Moving",n[n.Dead=2]="Dead"})(ge||(ge={}));var Ht;(function(n){n[n.None=0]="None",n[n.Attack=1]="Attack",n[n.AttackMove=2]="AttackMove"})(Ht||(Ht={}));class fy{toId=new Map;toName=[];intern(e){const t=this.toId.get(e);if(t!==void 0)return t;const i=this.toName.length;return this.toId.set(e,i),this.toName.push(e),i}nameOf(e){return this.toName[e]}get size(){return this.toName.length}entries(){return this.toName}}class dy{tick=0;rng;width;height;terrain;entities=new oy;players=[];types=new fy;events=[];eventsDropped=0;rules;game;nextEntityId=0;constructor(e){const{map:t,seed:i,playerCount:s}=e;if((t.width|0)<=0||(t.height|0)<=0)throw new RangeError("World: map dimensions must be positive");if(t.cells.length!==t.width*t.height)throw new RangeError(`World: map.cells length ${t.cells.length} != width*height ${t.width*t.height}`);this.width=t.width|0,this.height=t.height|0,this.terrain=Uint8Array.from(t.cells),this.rng=ld(i|0);const r=(e.startingCredits??0)|0;for(let o=0;o<(s|0);o++)this.players.push({index:o,credits:r,powerProduced:0,powerDrained:0});this.rules=e.rules??uy,this.game=Py(s|0,this.width,this.height,e.oreByCell),this.game.global.oreGrowthTimer=py(this.rules)}inBounds(e,t){return e>=0&&t>=0&&e<this.width&&t<this.height}terrainAt(e,t){return this.inBounds(e,t)?this.terrain[t*this.width+e]:In.Blocked}isPassable(e,t){return this.inBounds(e,t)&&this.terrainAt(e,t)===In.Clear}allocEntityId(){const e=this.nextEntityId;return this.nextEntityId=this.nextEntityId+1|0,e}peekNextEntityId(){return this.nextEntityId}restoreNextEntityId(e){this.nextEntityId=e|0}player(e){return this.players[e]}pushEvent(e){if(this.events.push(e),this.events.length>Cu){const t=this.events.length-Cu;this.events.splice(0,t),this.eventsDropped=this.eventsDropped+t|0}}}const Cu=512;function hy(n){return new dy(n)}function ho(){return{combatMode:Ht.None,combatTargetId:-1,weaponCooldown:0,veterancy:0,veterancyPoints:0,lastAttackerId:-1,leashX:-1,leashY:-1}}function py(n){if(!n.general.tiberiumGrows)return 0;const i=BigInt(n.general.growthRateFx|0)*BigInt(60*15),s=65536n,r=(i+s/2n)/s,o=Number(r);return o<1?0:o|0}function po(n,e,t){return n.inBounds(e,t)?n.game.global.unitOccupancy[t*n.width+e]:0}function Zn(n,e,t){return po(n,e,t)>0}function mo(n,e,t){if(!n.inBounds(e,t))return;const i=n.game.global,s=t*n.width+e;i.unitOccupancy[s]=i.unitOccupancy[s]+1&65535}function Hc(n,e,t){if(!n.inBounds(e,t))return;const i=n.game.global,s=t*n.width+e,r=i.unitOccupancy[s];r>0&&(i.unitOccupancy[s]=r-1&65535)}const Kr={ConstructionComplete:"ConstructionComplete",BuildingPlaced:"BuildingPlaced",CannotDeploy:"CannotDeploy"};function go(n,e,t,i){const s=[];for(let r=0;r<i;r++)for(let o=0;o<t;o++)s.push({x:n+o|0,y:e+r|0});return s}const _o=8;function is(n,e,t,i,s,r=_o){const o=n.game.global.occupancy,a=e+i-1,c=t+s-1,l=(u,f)=>n.inBounds(u,f)&&n.isPassable(u,f)&&o[f*n.width+u]===0&&!Zn(n,u,f);for(let u=1;u<=r;u++){const f=e-u,d=t-u,m=a+u,g=c+u;for(let _=d;_<=g;_++)for(let h=f;h<=m;h++)if(!(h>=f+1&&h<=m-1&&_>=d+1&&_<=g-1)&&l(h,_))return{x:h,y:_}}}function my(n,e,t,i,s,r,o=_o){const a=n.game.global.occupancy,c=e+i-1,l=t+s-1,u=(f,d)=>n.inBounds(f,d)&&n.isPassable(f,d)&&a[d*n.width+f]===0&&!Zn(n,f,d);for(let f=1;f<=o;f++){const d=e-f,m=t-f,g=c+f,_=l+f,h=[];for(let x=m;x<=_;x++)for(let b=d;b<=g;b++)b>=d+1&&b<=g-1&&x>=m+1&&x<=_-1||h.push({x:b,y:x});const p=h.length;if(p===0)continue;const y=(r%p+p)%p|0;for(let x=0;x<p;x++){const b=h[(x+y)%p];if(u(b.x,b.y))return b}}}function md(n,e,t,i,s,r=_o){const o=n.game.global.occupancy,a=e+i-1,c=t+s-1,l=(u,f)=>n.inBounds(u,f)&&n.isPassable(u,f)&&o[f*n.width+u]===0&&!Zn(n,u,f);for(let u=1;u<=r;u++){const f=e-u,d=t-u,m=a+u,g=c+u,_=[];for(let h=d;h<=g;h++)for(let p=f;p<=m;p++)p>=f+1&&p<=m-1&&h>=d+1&&h<=g-1||_.push({x:p,y:h});_.sort((h,p)=>{const y=h.x+h.y,x=p.x+p.y;return y!==x?x-y:h.y!==p.y?p.y-h.y:h.x-p.x});for(const h of _)if(l(h.x,h.y))return h}}function gd(n,e,t){return n.inBounds(e,t)?n.game.global.occupancy[t*n.width+e]:0}function _d(n,e,t,i){n.inBounds(e,t)&&(n.game.global.occupancy[t*n.width+e]=i&65535)}function vd(n,e,t,i){return{x:n-(t-1>>1)|0,y:e-(i-1>>1)|0}}function je(n,e){const t=n.types.nameOf(e.typeId);if(t!==void 0)return st(n.rules,t)}function xd(n,e,t,i,s,r,o=-1,a=-1){const c=r>=0?r+1&65535:0,l=[];let u=!0;for(const f of go(e,t,i,s)){const d=n.inBounds(f.x,f.y),m=d&&n.isPassable(f.x,f.y),g=gd(n,f.x,f.y),_=g===0||g===c,h=f.x===o&&f.y===a,p=d?po(n,f.x,f.y):0,x=d&&m&&_&&(p===0||h&&p===1);x||(u=!1),l.push({x:f.x,y:f.y,ok:x})}return{perCell:l,allOk:u}}function gy(n,e,t,i,s,r,o,a){const c=Math.max(0,n-o-1,s-t-1),l=Math.max(0,e-a-1,r-i-1);return c>=l?c:l}function _y(n,e,t,i,s){const r=t,o=i,a=t+s.foundation.w-1,c=i+s.foundation.h-1,l=s.adjacentRange;for(const u of n.entities.valuesInOrder()){if(u.owner!==e||u.state===ge.Dead)continue;const f=je(n,u);if(f===void 0||!f.isBaseNormal)continue;const d=u.cellX,m=u.cellY,g=u.cellX+f.foundation.w-1,_=u.cellY+f.foundation.h-1;if(gy(r,o,a,c,d,m,g,_)<=l)return!0}return!1}function Vi(n,e,t,i,s){const r=st(n.rules,t);if(r===void 0||n.player(e)===void 0)return{ok:!1,perCellValidity:[],cellsOk:!1,adjacencyOk:!1};const o=xd(n,i,s,r.foundation.w,r.foundation.h,-1),a=[];let c=o.allOk;for(const u of o.perCell){const f=yo(n,e,u.x,u.y),d=u.ok&&f;d||(c=!1),a.push(d===u.ok?u:{x:u.x,y:u.y,ok:d})}const l=_y(n,e,i,s,r);return{ok:c&&l,perCellValidity:a,cellsOk:c,adjacencyOk:l}}function vy(n,e,t){const i=e.id+1&65535;for(const s of go(e.cellX,e.cellY,t.foundation.w,t.foundation.h))_d(n,s.x,s.y,i)}function xy(n,e,t){const i=e.id+1&65535;for(const s of go(e.cellX,e.cellY,t.foundation.w,t.foundation.h))gd(n,s.x,s.y)===i&&_d(n,s.x,s.y,0)}function yy(n,e){const t=n.entities.get(e);if(t===void 0)return!1;const i=je(n,t);return i!==void 0&&xy(n,t,i),t.state=ge.Dead,n.entities.delete(e),!0}function yd(n,e,t,i,s,r){const o=oe>>1,a=n.allocEntityId(),c={id:a,typeId:n.types.intern(t.typeName),owner:e,cellX:i|0,cellY:s|0,posX:(i|0)*oe+o,posY:(s|0)*oe+o,facing:0,turretFacing:0,hp:r|0,state:ge.Idle,spawnTick:n.tick,hasTarget:!1,targetX:0,targetY:0,path:[],pathIndex:0,arrivalDiversions:0,moveBudgetCarry:0,pathDockGoal:!1,moveSpeed:0,...ho()};return n.entities.set(a,c),vy(n,c,t),c}function Sy(n,e,t){if(e<=0)return t;const i=t*n+(e>>1);let s=Math.trunc(i/e);return s<1&&(s=1),s>t&&(s=t),s|0}function My(n,e,t){const i=(g,_)=>(n.pushEvent({tick:n.tick,kind:Kr.CannotDeploy,detail:`p${e} ${_}`}),{ok:!1,buildingId:-1,reason:g}),s=n.entities.get(t);if(s===void 0)return i("no-entity",`deploy: no entity ${t}`);if(s.owner!==e)return i("not-owner",`deploy: entity ${t} not owned by ${e}`);if(s.state===ge.Dead)return i("dead",`deploy: entity ${t} dead`);const r=n.types.nameOf(s.typeId),o=r!==void 0?Ye(n.rules,r):void 0;if(o===void 0||o.deploysInto===void 0||o.deploysInto==="")return i("not-deployable",`deploy: entity ${t} type ${r??"?"} not deployable`);const a=st(n.rules,o.deploysInto);if(a===void 0)return i("no-building-def",`deploy: ${o.deploysInto} has no building def`);const{w:c,h:l}=a.foundation,u=vd(s.cellX,s.cellY,c,l),{allOk:f}=xd(n,u.x,u.y,c,l,t,s.cellX,s.cellY);if(!f)return i("blocked",`deploy: footprint at ${u.x},${u.y} blocked`);const d=Sy(s.hp,o.strength,a.strength);Hc(n,s.cellX,s.cellY),n.entities.delete(t);const m=yd(n,e,a,u.x,u.y,d);return n.pushEvent({tick:n.tick,kind:Kr.ConstructionComplete,detail:`p${e} ${vt(a.typeName)}@${u.x},${u.y}`}),{ok:!0,buildingId:m.id,reason:""}}function Ey(n,e,t,i,s){const r=st(n.rules,t);if(r===void 0)return{ok:!1,buildingId:-1,reason:"unknown-type"};if(n.player(e)===void 0)return{ok:!1,buildingId:-1,reason:"bad-player"};const o=vo(n,e),a=vt(t);if(!o.has(a))return{ok:!1,buildingId:-1,reason:"not-ready"};const c=Vi(n,e,t,i,s);if(!c.ok)return{ok:!1,buildingId:-1,reason:c.cellsOk?"out-of-radius":"blocked"};const l=yd(n,e,r,i,s,r.strength);return o.delete(a),n.pushEvent({tick:n.tick,kind:Kr.BuildingPlaced,detail:`p${e} ${a}@${i},${s}`}),n.pushEvent({tick:n.tick,kind:Kr.ConstructionComplete,detail:`p${e} ${a}@${i},${s}`}),{ok:!0,buildingId:l.id,reason:""}}const Ru=new WeakMap;function vo(n,e){let t=Ru.get(n);t===void 0&&(t=new Map,Ru.set(n,t));let i=t.get(e);return i===void 0&&(i=new Set,t.set(e,i)),i}function by(n,e,t){vo(n,e).add(vt(t))}function Ty(n){return n+31>>5}function Ay(n,e){const t=Ty((n|0)*(e|0));return{explored:new Uint32Array(t),visible:new Uint32Array(t)}}function Sd(n,e){if(e<0)return!1;const t=e>>5;return t>=n.length?!1:(n[t]&1<<(e&31))!==0}function xo(n,e,t,i){if(!n.inBounds(t,i))return!1;const s=n.game.players[e]?.fog;return s===void 0?!1:Sd(s.visible,i*n.width+t)}function yo(n,e,t,i){if(!n.inBounds(t,i))return!1;const s=n.game.players[e]?.fog;return s===void 0?!1:Sd(s.explored,i*n.width+t)}function wy(n,e){const t=je(n,e);if(t!==void 0)return t.sight>0?t.sight:0;const i=n.types.nameOf(e.typeId),r=(i!==void 0?Ye(n.rules,i):void 0)?.sight??0;return r>0?r:0}function Iu(n,e,t,i,s,r){const o=r|0,a=o*o,c=s-o<0?0:s-o,l=s+o>=t?t-1:s+o;for(let u=c;u<=l;u++){const f=u-s,d=f*f,m=a-d;if(m<0)continue;let g=0;for(;(g+1)*(g+1)<=m;)g++;let _=i-g,h=i+g;_<0&&(_=0),h>=e&&(h=e-1);const p=u*e;for(let y=_;y<=h;y++){const x=p+y,b=x>>5,C=1<<(x&31);n.visible[b]|=C,n.explored[b]|=C}}}function Cy(n){const e=n.game.players;for(let s=0;s<e.length;s++)e[s].fog.visible.fill(0);const t=n.width,i=n.height;for(const s of n.entities.valuesInOrder()){if(s.state===ge.Dead)continue;const r=s.owner;if(r<0||r>=e.length)continue;const o=e[r].fog,a=wy(n,s),c=je(n,s);if(c!==void 0){const l=c.foundation.w,u=c.foundation.h;for(let f=0;f<u;f++)for(let d=0;d<l;d++)Iu(o,t,i,s.cellX+d,s.cellY+f,a)}else Iu(o,t,i,s.cellX,s.cellY,a)}}var Oe;(function(n){n[n.Building=0]="Building",n[n.Infantry=1]="Infantry",n[n.Vehicle=2]="Vehicle",n[n.Defense=3]="Defense"})(Oe||(Oe={}));const Md=4;var Ct;(function(n){n[n.Queued=0]="Queued",n[n.Building=1]="Building",n[n.Ready=2]="Ready",n[n.OnHold=3]="OnHold"})(Ct||(Ct={}));var He;(function(n){n[n.Idle=0]="Idle",n[n.SeekOre=1]="SeekOre",n[n.Harvesting=2]="Harvesting",n[n.ReturnToRefinery=3]="ReturnToRefinery",n[n.Docking=4]="Docking",n[n.Unloading=5]="Unloading",n[n.Manual=6]="Manual",n[n.Stopped=7]="Stopped"})(He||(He={}));function Ry(){const n=[];for(let e=0;e<Md;e++)n.push({kind:e,items:[],primaryEntityId:-1,progressAccFx:0});return n}function Iy(n,e){return{economy:{oreStored:0,storageCapacity:0},power:{produced:0,drained:0,isLowPower:!1,powerShortFx:0},production:Ry(),fog:Ay(n,e),established:!1,defeated:!1}}function Py(n,e,t,i){const s=e|0,r=t|0,o=s*r;if(i!==void 0&&i.length!==o)throw new RangeError(`createGameState: oreByCell length ${i.length} != width*height ${o}`);const a=[];for(let c=0;c<(n|0);c++)a.push(Iy(s,r));return{players:a,global:{width:s,height:r,occupancy:new Uint16Array(o),oreByCell:i?Uint16Array.from(i):new Uint16Array(o),unitOccupancy:new Uint16Array(o),harvesters:new Map,docks:new Map,oreGrowthTimer:0,matchOver:!1,winner:-1}}}const Pu={LowPower:"LowPower",PowerRestored:"PowerRestored"};function Dy(n,e){if(e.state===ge.Dead)return 0;const t=je(n,e);return t===void 0?0:t.power|0}function Ly(n,e){let t=0,i=0;for(const s of n.entities.valuesInOrder()){if(s.owner!==e)continue;const r=Dy(n,s);r>0?t=t+r|0:r<0&&(i=i-r|0)}return{produced:t,drained:i}}function Uy(n){for(let e=0;e<n.players.length;e++){const t=n.players[e],i=n.game.players[e],{produced:s,drained:r}=Ly(n,e),o=r>s,a=i.power.isLowPower;i.power.produced=s,i.power.drained=r,i.power.isLowPower=o,i.power.powerShortFx=o&&r>0?Math.trunc((r-s)*65536/r)|0:0,t.powerProduced=s,t.powerDrained=r,o&&!a?n.pushEvent({tick:n.tick,kind:Pu.LowPower,detail:`p${e}`}):!o&&a&&n.pushEvent({tick:n.tick,kind:Pu.PowerRestored,detail:`p${e}`})}}const Ed=10,bd=14,Ny=65536,jr=[1,-1,0,0,1,-1,1,-1],Zr=[0,0,1,-1,1,1,-1,-1],Td=[!1,!1,!1,!1,!0,!0,!0,!0];function Pr(n,e,t){return n.isPassable(e,t)?n.game.global.occupancy[t*n.width+e]===0:!1}function Ad(n,e,t,i,s){const r=e+jr[i],o=t+Zr[i];return!(!Pr(n,r,o)&&!s(r,o)||Td[i]&&(!Pr(n,e+jr[i],t)||!Pr(n,e,t+Zr[i])))}function Du(n,e,t,i){const s=n<t?t-n:n-t,r=e<i?i-e:e-i,o=s<r?s:r,a=s<r?r:s;return Ed*(a-o)+bd*o}class Oy{items=[];fKeys=[];hKeys=[];get size(){return this.items.length}less(e,t){const i=this.fKeys[e],s=this.fKeys[t];if(i!==s)return i<s;const r=this.hKeys[e],o=this.hKeys[t];return r!==o?r<o:this.items[e]<this.items[t]}swap(e,t){const i=this.items,s=this.fKeys,r=this.hKeys,o=i[e];i[e]=i[t],i[t]=o;const a=s[e];s[e]=s[t],s[t]=a;const c=r[e];r[e]=r[t],r[t]=c}push(e,t,i){this.items.push(e),this.fKeys.push(t),this.hKeys.push(i);let s=this.items.length-1;for(;s>0;){const r=s-1>>1;if(!this.less(s,r))break;this.swap(s,r),s=r}}pop(){const e=this.items,t=this.fKeys,i=this.hKeys,s=e[0],r=e.pop(),o=t.pop(),a=i.pop();if(e.length>0){e[0]=r,t[0]=o,i[0]=a;let c=0;const l=e.length;for(;;){const u=2*c+1,f=2*c+2;let d=c;if(u<l&&this.less(u,d)&&(d=u),f<l&&this.less(f,d)&&(d=f),d===c)break;this.swap(c,d),c=d}}return s}}function vi(n,e,t,i={}){const s=n.width,r=n.height,o=e.x|0,a=e.y|0,c=t.x|0,l=t.y|0;if(!n.inBounds(o,a)||!n.inBounds(c,l))return null;if(o===c&&a===l)return[{x:o,y:a}];const u=i.allowOccupiedGoal===!0;if(!(u?n.isPassable(c,l):Pr(n,c,l)))return null;const d=(T,R)=>u&&T===c&&R===l&&n.isPassable(T,R),m=s*r,g=a*s+o,_=l*s+c,h=new Int32Array(m).fill(2147483647),p=new Int32Array(m),y=new Int32Array(m).fill(-1),x=new Uint8Array(m);h[g]=0,p[g]=Du(o,a,c,l);const b=new Oy;b.push(g,h[g]+p[g],p[g]);const C=Math.max(1,(i.maxExpansions??Ny)|0);let w=0;for(;b.size>0;){const T=b.pop();if(x[T]===1)continue;if(T===_)return By(y,g,_,s);if(x[T]=1,++w>C)return null;const R=T%s,$=(T-R)/s,v=h[T];for(let M=0;M<8;M++){if(!Ad(n,R,$,M,d))continue;const G=R+jr[M],P=$+Zr[M],O=Td[M],B=P*s+G;if(x[B]===1)continue;const F=v+(O?bd:Ed);if(F<h[B]){y[B]=T,h[B]=F;const W=Du(G,P,c,l);p[B]=W,b.push(B,F+W,W)}}}return null}function Fy(n,e,t={}){const i=n.width,s=n.height,r=i*s,o=new Uint8Array(r),a=e.x|0,c=e.y|0;if(!n.inBounds(a,c))return o;const l=()=>!1,u=Math.max(1,(t.maxExpansions??r)|0),f=new Int32Array(r);let d=0,m=0;const g=c*i+a;o[g]=1,f[m++]=g;let _=0;for(;d<m;){const h=f[d++];if(++_>u)break;const p=h%i,y=(h-p)/i;for(let x=0;x<8;x++){if(!Ad(n,p,y,x,l))continue;const b=p+jr[x],w=(y+Zr[x])*i+b;o[w]!==1&&(o[w]=1,f[m++]=w)}}return o}function By(n,e,t,i){const s=[];let r=t;for(;r!==-1&&(s.push(r),r!==e);)r=n[r];const o=new Array(s.length);for(let a=0;a<s.length;a++){const c=s[s.length-1-a],l=c%i;o[a]={x:l,y:(c-l)/i}}return o}const ky=15,wd=10,Hy=14,_r=2;function Lu(n,e){const t=n>=e?n:e,i=n>=e?e:n;return wd*(t-i)+Hy*i}function zy(n){const e=n|0;if(e<=0)return ky;const i=(e>100?100:e)*oe/100|0;return i<1?1:i>255?255:i}function Cd(n,e){const t=n.types.nameOf(e.typeId),i=t!==void 0?Ye(n.rules,t):void 0;return zy(i?.speed??0)}const Gy=8192,Vy=1638,Uu=2048,Nu=16384;function zc(n,e){const t=n.types.nameOf(e.typeId),s=(t!==void 0?Ye(n.rules,t):void 0)?.rot;if(s===void 0||s<=0)return Gy;const r=s*Vy|0;return r<Uu?Uu:r>Nu?Nu:r}const Wy=pi>>4;function Xy(n,e,t){const i=t.x-e.posX,s=t.y-e.posY;if(i===0&&s===0)return!0;const r=dd(i,s),o=Fc(e.facing,r),a=o<0?-o:o,c=zc(n,e);return a<=c?(e.facing=r,!0):(e.facing=fd(e.facing,o<0?-c:c),a-c<=Wy)}function Yy(n,e,t){return t*n.width+e|0}function mc(n,e,t){if(t===null||t.length===0)return ut(e),!1;const i=t[t.length-1],s=ud({x:i.x,y:i.y}),r=new Array(t.length);for(let a=0;a<t.length;a++)r[a]=Yy(n,t[a].x,t[a].y);e.path=r,e.moveBudgetCarry=0;let o=0;t.length>1&&t[0].x===e.cellX&&t[0].y===e.cellY&&(o=1),e.pathIndex=o,e.hasTarget=!0,e.targetX=s.x,e.targetY=s.y,e.state=ge.Moving;{const a=n.types.nameOf(e.typeId),c=a!==void 0?Ye(n.rules,a):void 0;e.moveSpeed=pd(n.rules,e.veterancy,Cd(n,e),c)}return e.arrivalDiversions=0,!0}const $y=3,qy=24;function pn(n,e,t,i,s={}){const r=s.allowOccupiedGoal===!0;let o=t,a=i;if(!r&&Ky(n,e,t,i)){const f=is(n,t,i,1,1);f!==void 0&&(o=f.x,a=f.y)}const c=r?{allowOccupiedGoal:!0}:{},l=vi(n,{x:e.cellX,y:e.cellY},{x:o,y:a},c),u=mc(n,e,l);return u&&(e.pathDockGoal=r),u}function Ky(n,e,t,i){return e.cellX===t&&e.cellY===i||Rd(n,e)||!Zn(n,t,i)?!1:jy(n,e,t,i)}function jy(n,e,t,i){for(const s of n.entities.valuesInOrder())if(s.id!==e.id&&s.state===ge.Idle&&s.cellX===t&&s.cellY===i)return!0;return!1}function Rd(n,e){return n.game.global.harvesters.has(e.id)}function ut(n){n.hasTarget=!1,n.state=ge.Idle,n.moveSpeed=0,n.path=[],n.pathIndex=0,n.moveBudgetCarry=0,n.pathDockGoal=!1}function Zy(n,e){if(e.pathIndex<0||e.pathIndex>=e.path.length)return null;const t=e.path[e.pathIndex],i=t%n.width,s=(t-i)/n.width;return ud({x:i,y:s})}function Ou(n,e){if(e.pathIndex<0||e.pathIndex>=e.path.length)return null;const t=e.path[e.pathIndex],i=t%n.width;return{x:i,y:(t-i)/n.width}}function cn(n,e,t){return n.isPassable(e,t)?n.game.global.occupancy[t*n.width+e]===0:!1}const Jy=[-1,0,1,-1,1,-1,0,1],Qy=[-1,-1,-1,0,0,1,1,1];function eS(n,e,t,i){const s=(i%8+8)%8|0;for(let r=0;r<8;r++){const o=(r+s)%8,a=Jy[o],c=Qy[o],l=e+a,u=t+c;if(!(!n.inBounds(l,u)||!cn(n,l,u)||Zn(n,l,u))&&!(a!==0&&c!==0&&(!cn(n,e+a,t)||!cn(n,e,t+c))))return{x:l,y:u}}}function tS(n,e){e.state!==ge.Moving||!e.hasTarget||(Hc(n,e.cellX,e.cellY),nS(n,e),mo(n,e.cellX,e.cellY))}function nS(n,e){if(e.state!==ge.Moving||!e.hasTarget||e.moveSpeed<=0)return;let t=e.moveSpeed<_r?_r:e.moveSpeed,i=Ou(n,e);if(i===null){e.posX=e.targetX,e.posY=e.targetY;const r=an({x:e.posX,y:e.posY});e.cellX=r.x,e.cellY=r.y,ut(e);return}if(!cn(n,i.x,i.y)){let r=an({x:e.targetX,y:e.targetY});const o=!cn(n,r.x,r.y);let a={};if(o)if(e.pathDockGoal)a={allowOccupiedGoal:!0};else{const l=is(n,r.x,r.y,1,1);if(l===void 0){ut(e);return}r=l}const c=vi(n,{x:e.cellX,y:e.cellY},{x:r.x,y:r.y},a);if(c===null){ut(e);return}if(mc(n,e,c),t=e.moveSpeed<_r?_r:e.moveSpeed,i=Ou(n,e),i===null||t<=0){ut(e);return}}let s=t*wd+e.moveBudgetCarry;for(e.moveBudgetCarry=0;s>0;){const r=Zy(n,e);if(r===null||!Xy(n,e,r))break;const a=r.x-e.posX,c=r.y-e.posY,l=a<0?-a:a,u=c<0?-c:c,f=Lu(l,u);if(f<=s){if(e.posX=r.x,e.posY=r.y,s-=f,e.pathIndex=e.pathIndex+1|0,e.pathIndex>=e.path.length){const m=an({x:e.posX,y:e.posY});if(!Rd(n,e)&&Zn(n,m.x,m.y)&&e.arrivalDiversions<qy){const _=e.id*2654435761+e.arrivalDiversions*40503|0;if(e.arrivalDiversions>=$y){const p=eS(n,m.x,m.y,_);if(p!==void 0){e.posX=p.x*oe+(oe>>1),e.posY=p.y*oe+(oe>>1),e.cellX=p.x,e.cellY=p.y,ut(e);return}}const h=my(n,m.x,m.y,1,1,_,_o);if(h!==void 0&&(h.x!==m.x||h.y!==m.y)){e.cellX=m.x,e.cellY=m.y;const p=vi(n,{x:m.x,y:m.y},{x:h.x,y:h.y});if(p!==null){const y=e.arrivalDiversions+1|0;mc(n,e,p),e.arrivalDiversions=y;return}}}e.cellX=m.x,e.cellY=m.y,ut(e);return}const d=an({x:e.posX,y:e.posY});e.cellX=d.x,e.cellY=d.y}else{const d=Math.trunc(a*s/f),m=Math.trunc(c*s/f);if(d===0&&m===0){e.moveBudgetCarry=s|0;break}e.posX=e.posX+d|0,e.posY=e.posY+m|0;const g=d<0?-d:d,_=m<0?-m:m;s-=Lu(g,_);const h=an({x:e.posX,y:e.posY});e.cellX=h.x,e.cellY=h.y}}}const Jr={OreDepleted:"OreDepleted",HarvesterFull:"HarvesterFull",CreditsChanged:"CreditsChanged",SilosNeeded:"SilosNeeded"},Id=3,gc=2,iS=1,sS=255;function rS(n){const t=BigInt(n|0)*BigInt(60*Vc),i=65536n,s=(t+i/2n)/i,r=Number(s);return r<1?1:r|0}function So(n,e){if(e.state===ge.Dead)return!1;const t=n.types.nameOf(e.typeId);return t===void 0?!1:Ye(n.rules,t)?.isHarvester===!0}function Pd(n,e){const t=n.types.nameOf(e.typeId);return t===void 0?0:Ye(n.rules,t)?.harvesterCapacity??0}function ks(n,e){const t=n.game.global.harvesters;let i=t.get(e);return i===void 0&&(i={entityId:e,phase:He.Idle,cargo:0,oreCellX:-1,oreCellY:-1,refineryId:-1,timer:0,directedCellX:-1,directedCellY:-1,lastFailedOreCell:-1,seekFailures:0,pinnedRefinery:0},t.set(e,i)),i}function Gc(n,e){const t=n.game.global.docks;let i=t.get(e);return i===void 0&&(i={refineryId:e,occupantId:-1,queue:[]},t.set(e,i)),i}function Mo(n,e,t){const i=e|0,s=t+n.foundation.h-1|0;return{x:i,y:s}}function Jn(n,e){const t=je(n,e);if(!(t===void 0||!t.isRefinery))return Mo(t,e.cellX,e.cellY)}function Dd(n,e,t){const i=je(n,e);if(i===void 0||!i.isRefinery)return;const s=Mo(i,e.cellX,e.cellY),r={x:t.cellX,y:t.cellY};if(t.cellX===s.x&&t.cellY===s.y||vi(n,r,s,{allowOccupiedGoal:!0})!==null)return s;const o=e.cellX,a=e.cellY,c=o+i.foundation.w-1,l=a+i.foundation.h-1,u=n.game.global;for(let f=1;f<=Ld;f++){const d=o-f,m=a-f,g=c+f,_=l+f;for(let h=m;h<=_;h++)for(let p=d;p<=g;p++)if(!(p>=d+1&&p<=g-1&&h>=m+1&&h<=_-1)&&!(!n.inBounds(p,h)||!n.isPassable(p,h))&&u.occupancy[h*u.width+p]===0&&vi(n,r,{x:p,y:h})!==null)return{x:p,y:h}}}const Ld=4;function oS(n,e,t,i){const s=je(n,e);if(s===void 0)return;const r=e.cellX,o=e.cellY,a=r+s.foundation.w-1,c=o+s.foundation.h-1,l=n.game.global,u={x:i.cellX,y:i.cellY};let f=0;for(let d=1;d<=Ld;d++){const m=r-d,g=o-d,_=a+d,h=c+d;for(let p=g;p<=h;p++)for(let y=m;y<=_;y++)if(!(y>=m+1&&y<=_-1&&p>=g+1&&p<=h-1)&&!(!n.inBounds(y,p)||!n.isPassable(y,p))&&l.occupancy[p*l.width+y]===0&&l.unitOccupancy[p*l.width+y]===0&&vi(n,u,{x:y,y:p})!==null){if(f===t)return{x:y,y:p};f++}}}function Dr(n,e,t,i=-1,s=-1,r=-1,o=0){const a=n.game.global,c=a.oreByCell,l=a.occupancy,u=a.width,f=(_,h)=>c[h*u+_]>0&&l[h*u+_]===0&&(r<0||h*u+_!==r);if(i>=0&&s>=0&&n.inBounds(i,s)&&f(i,s))return{x:i|0,y:s|0};let d=-1,m=-1,g=-1;for(let _=0;;_++){let h,p=0;for(let y=0;y<a.height;y++)for(let x=0;x<u;x++){if(!f(x,y))continue;const b=x-e,C=y-t,w=b*b+C*C;d>=0&&(w<d||w===d&&(y<m||y===m&&x<=g))||(h===void 0||w<p)&&(h={x,y},p=w)}if(h===void 0||_>=o)return h;d=p,m=h.y,g=h.x}}function aS(n,e,t,i){let s,r=0;for(const o of n.entities.valuesInOrder()){if(o.owner!==e||o.state===ge.Dead)continue;const a=Jn(n,o);if(a===void 0)continue;const c=a.x-t,l=a.y-i,u=c*c+l*l;(s===void 0||u<r)&&(s=o,r=u)}return s}function cS(n,e,t,i,s){const r=[];for(const o of n.entities.valuesInOrder()){if(o.owner!==t||o.state===ge.Dead)continue;const a=Jn(n,o);if(a===void 0)continue;const c=a.x-i,l=a.y-s;r.push({e:o,dist:c*c+l*l})}r.sort((o,a)=>o.dist-a.dist||o.e.id-a.e.id);for(const o of r){const a=Dd(n,o.e,e);if(a!==void 0)return{refinery:o.e,approach:a}}}function xi(n,e,t,i,s=!1){return pn(n,e,t,i,s?{allowOccupiedGoal:!0}:{})?!0:(ut(e),!1)}function Wi(n,e,t){return n.cellX===e&&n.cellY===t}function lS(n,e,t,i,s,r=-1){if(n.player(e)===void 0)return{ok:!1,reason:"bad-player"};const o=n.entities.get(t);if(o===void 0)return{ok:!1,reason:"no-entity"};if(o.owner!==e)return{ok:!1,reason:"not-owner"};if(o.state===ge.Dead)return{ok:!1,reason:"dead"};if(!So(n,o))return{ok:!1,reason:"not-harvester"};const a=ks(n,t),c=Pd(n,o),l=r|0,u=l>=0?n.entities.get(l):void 0,f=u!==void 0&&u.owner===e&&u.state!==ge.Dead&&Jn(n,u)!==void 0;return l>=0&&f?a.pinnedRefinery===1&&a.refineryId===l&&(a.phase===He.SeekOre||a.phase===He.Harvesting||a.phase===He.ReturnToRefinery||a.phase===He.Docking||a.phase===He.Unloading)?{ok:!0,reason:""}:(Qr(n,t,a.refineryId),a.refineryId=l,a.pinnedRefinery=1,a.directedCellX=-1,a.directedCellY=-1,a.oreCellX=-1,a.oreCellY=-1,a.phase=a.cargo>0?He.ReturnToRefinery:He.SeekOre,{ok:!0,reason:""}):(a.directedCellX=i|0,a.directedCellY=s|0,a.pinnedRefinery=0,a.cargo<c&&(Qr(n,t,a.refineryId),a.refineryId=-1,a.phase=He.SeekOre,a.oreCellX=-1,a.oreCellY=-1),{ok:!0,reason:""})}function uS(n,e){const t=n.entities.get(e);if(t===void 0||!So(n,t)||!n.game.global.harvesters.has(e))return!1;const i=ks(n,e);return Qr(n,e,i.refineryId),i.refineryId=-1,i.pinnedRefinery=0,i.oreCellX=-1,i.oreCellY=-1,i.directedCellX=-1,i.directedCellY=-1,i.timer=0,i.phase=He.Manual,!0}function fS(n,e){const t=n.entities.get(e);if(t===void 0||!So(n,t)||!n.game.global.harvesters.has(e))return!1;const i=ks(n,e);return Qr(n,e,i.refineryId),i.refineryId=-1,i.pinnedRefinery=0,i.oreCellX=-1,i.oreCellY=-1,i.directedCellX=-1,i.directedCellY=-1,i.timer=0,i.phase=He.Stopped,!0}function Ud(n,e,t){const i=je(n,t);if(i===void 0||i.freeUnit==="")return-1;const s=Ye(n.rules,i.freeUnit);if(s===void 0)return-1;const r=md(n,t.cellX,t.cellY,i.foundation.w,i.foundation.h);if(r===void 0)return-1;const o=oe>>1,a=n.allocEntityId(),c={id:a,typeId:n.types.intern(vt(i.freeUnit)),owner:e,cellX:r.x|0,cellY:r.y|0,posX:(r.x|0)*oe+o,posY:(r.y|0)*oe+o,facing:0,turretFacing:0,hp:s.strength|0,state:ge.Idle,spawnTick:n.tick,hasTarget:!1,targetX:0,targetY:0,path:[],pathIndex:0,arrivalDiversions:0,moveBudgetCarry:0,pathDockGoal:!1,moveSpeed:0,...ho()};return n.entities.set(a,c),mo(n,c.cellX,c.cellY),s.isHarvester&&ks(n,a),a}function dS(n){const e=n.players.map(t=>t.credits);hS(n),pS(n),mS(n),TS(n),AS(n),wS(n,e)}function hS(n){const e=new Array(n.players.length).fill(0);for(const t of n.entities.valuesInOrder()){if(t.owner<0||t.owner>=e.length||t.state===ge.Dead)continue;const i=je(n,t);i===void 0||i.storage<=0||(e[t.owner]=e[t.owner]+i.storage|0)}for(let t=0;t<n.players.length;t++)n.game.players[t].economy.storageCapacity=e[t]}function pS(n){const e=n.game.global;for(const t of[...e.harvesters.keys()].sort((i,s)=>i-s)){const i=n.entities.get(t);(i===void 0||i.state===ge.Dead)&&e.harvesters.delete(t)}for(const t of[...e.docks.keys()].sort((i,s)=>i-s)){const i=n.entities.get(t);if(i===void 0||i.state===ge.Dead){e.docks.delete(t);continue}const r=e.docks.get(t);r.occupantId>=0&&!n.game.global.harvesters.has(r.occupantId)&&(r.occupantId=-1),r.queue.length>0&&(r.queue=r.queue.filter(o=>n.game.global.harvesters.has(o)))}}function mS(n){const e=n.game.global,t=[...e.harvesters.keys()].sort((i,s)=>i-s);for(let i=0;i<t.length;i++){const s=t[i],r=n.entities.get(s);r===void 0||r.state===ge.Dead||So(n,r)&&gS(n,r,e.harvesters.get(s))}}function gS(n,e,t){const i=Pd(n,e);switch(t.phase){case He.Idle:_S(n,e,t,i);return;case He.SeekOre:Nd(n,e,t);return;case He.Harvesting:SS(n,e,t,i);return;case He.ReturnToRefinery:Od(n,e,t);return;case He.Docking:ES(n,e,t);return;case He.Unloading:bS(n,e,t);return;case He.Manual:e.state!==ge.Moving&&(t.phase=He.Idle);return;case He.Stopped:return;default:t.phase=He.Idle;return}}function _S(n,e,t,i){if(i>0&&t.cargo>=i+1>>1){_c(n,e,t);return}if(t.lastFailedOreCell>=0&&(n.tick+e.id)%vS!==0){e.state!==ge.Moving&&ut(e);return}t.lastFailedOreCell=-1,t.phase=He.SeekOre,t.oreCellX=-1,t.oreCellY=-1,Nd(n,e,t)}const vS=64,Fu=8;function Nd(n,e,t){const i=n.game.global;if((t.oreCellX>=0&&t.oreCellY>=0&&n.inBounds(t.oreCellX,t.oreCellY)?i.oreByCell[t.oreCellY*i.width+t.oreCellX]:0)===0){let l=Dr(n,e.cellX,e.cellY,t.directedCellX,t.directedCellY,t.lastFailedOreCell,t.seekFailures);if(l===void 0&&t.seekFailures>0&&(t.seekFailures=0,l=Dr(n,e.cellX,e.cellY,t.directedCellX,t.directedCellY,t.lastFailedOreCell)),l===void 0){Bu(n,e,t);return}t.oreCellX=l.x,t.oreCellY=l.y}if(Wi(e,t.oreCellX,t.oreCellY)){t.phase=He.Harvesting,t.timer=Id,t.lastFailedOreCell=-1,t.seekFailures=0,ut(e);return}if(xi(n,e,t.oreCellX,t.oreCellY)){t.lastFailedOreCell=-1,t.seekFailures=0;return}const o=t.oreCellY*i.width+t.oreCellX,a=t.directedCellX>=0&&t.directedCellY>=0&&t.oreCellX===t.directedCellX&&t.oreCellY===t.directedCellY;a&&(t.directedCellX=-1,t.directedCellY=-1),t.lastFailedOreCell=o,a||(t.seekFailures=t.seekFailures+1|0);const c=Dr(n,e.cellX,e.cellY,t.directedCellX,t.directedCellY,o,t.seekFailures);if(c!==void 0&&xi(n,e,c.x,c.y)){t.oreCellX=c.x,t.oreCellY=c.y,t.seekFailures=0;return}Bu(n,e,t)}function Bu(n,e,t){if(t.phase=He.Idle,t.oreCellX=-1,t.oreCellY=-1,po(n,e.cellX,e.cellY)>1){const i=yS(n,e);if(i!==void 0&&xi(n,e,i.x,i.y))return}ut(e)}const xS=4;function yS(n,e){const t=n.game.global,i={x:e.cellX,y:e.cellY};for(let s=1;s<=xS;s++){const r=e.cellX-s,o=e.cellY-s,a=e.cellX+s,c=e.cellY+s;for(let l=o;l<=c;l++)for(let u=r;u<=a;u++)if(!(u>r&&u<a&&l>o&&l<c)&&!(!n.inBounds(u,l)||!n.isPassable(u,l))&&t.occupancy[l*t.width+u]===0&&t.unitOccupancy[l*t.width+u]===0&&vi(n,i,{x:u,y:l})!==null)return{x:u,y:l}}}function SS(n,e,t,i){const s=n.game.global;if(t.timer>0){t.timer=t.timer-1|0;return}const r=t.oreCellY*s.width+t.oreCellX,o=n.inBounds(t.oreCellX,t.oreCellY),a=o?s.oreByCell[r]:0;if(a>0&&t.cargo<i){const u=Math.min(iS,a,i-t.cargo);s.oreByCell[r]=a-u&65535,t.cargo=t.cargo+u|0,s.oreByCell[r]===0&&n.pushEvent({tick:n.tick,kind:Jr.OreDepleted,detail:`${t.oreCellX},${t.oreCellY}`}),t.timer=Id}const c=t.cargo>=i,l=!o||s.oreByCell[r]===0;if(c)n.pushEvent({tick:n.tick,kind:Jr.HarvesterFull,detail:`#${e.id}`}),_c(n,e,t);else if(l){const u=Dr(n,e.cellX,e.cellY,t.directedCellX,t.directedCellY);u!==void 0?(t.oreCellX=u.x,t.oreCellY=u.y,t.phase=He.SeekOre):t.cargo>0?_c(n,e,t):t.phase=He.Idle}}function _c(n,e,t){t.phase=He.ReturnToRefinery,t.pinnedRefinery===1&&MS(n,e.owner,t.refineryId)||(t.pinnedRefinery=0,t.refineryId=-1),Od(n,e,t)}function MS(n,e,t){if(t<0)return!1;const i=n.entities.get(t);return i!==void 0&&i.owner===e&&i.state!==ge.Dead&&Jn(n,i)!==void 0}function Od(n,e,t){let i=t.refineryId>=0?n.entities.get(t.refineryId):void 0;if((i===void 0||i.state===ge.Dead||Jn(n,i)===void 0)&&(t.pinnedRefinery=0,i=aS(n,e.owner,e.cellX,e.cellY),t.refineryId=i!==void 0?i.id:-1),i===void 0){ut(e);return}const s=Jn(n,i),r=Dd(n,i,e);if(Wi(e,s.x,s.y)||r!==void 0&&Wi(e,r.x,r.y)){t.phase=He.Docking,ut(e),ku(n,t.refineryId,e.id);return}if(r===void 0){if(n.tick%Fu===e.id%Fu){const o=cS(n,e,e.owner,e.cellX,e.cellY);if(o!==void 0){if(t.pinnedRefinery=0,t.refineryId=o.refinery.id,Wi(e,o.approach.x,o.approach.y)){t.phase=He.Docking,ut(e),ku(n,t.refineryId,e.id);return}xi(n,e,o.approach.x,o.approach.y,!0);return}}ut(e);return}xi(n,e,r.x,r.y,!0)}function Qr(n,e,t){if(t<0)return;const i=n.game.global.docks.get(t);i!==void 0&&(i.occupantId===e&&(i.occupantId=-1),i.queue.length>0&&(i.queue=i.queue.filter(s=>s!==e)))}function ku(n,e,t){const i=Gc(n,e);i.occupantId!==t&&(i.queue.includes(t)||i.queue.push(t))}function Fd(n,e,t){const i=t.refineryId>=0?n.entities.get(t.refineryId):void 0;if(i!==void 0&&i.state!==ge.Dead&&Jn(n,i)!==void 0)return!0;const r=t.refineryId>=0?n.game.global.docks.get(t.refineryId):void 0;return r!==void 0&&(r.occupantId===e.id&&(r.occupantId=-1),r.queue.length>0&&(r.queue=r.queue.filter(o=>o!==e.id))),t.refineryId=-1,t.pinnedRefinery=0,t.phase=He.ReturnToRefinery,ut(e),!1}function ES(n,e,t){if(!Fd(n,e,t))return;const i=Gc(n,t.refineryId);if(i.occupantId===e.id){t.phase=He.Unloading,t.timer=gc;return}const s=n.entities.get(t.refineryId),r=s!==void 0?Jn(n,s):void 0;if(i.occupantId<0&&i.queue.length>0&&i.queue[0]===e.id){i.queue.shift(),i.occupantId=e.id,t.phase=He.Unloading,t.timer=gc,r!==void 0&&!Wi(e,r.x,r.y)&&xi(n,e,r.x,r.y,!0);return}if(!i.queue.includes(e.id)&&i.occupantId!==e.id&&i.queue.push(e.id),r!==void 0&&s!==void 0&&Wi(e,r.x,r.y)&&e.state!==ge.Moving){const o=Math.max(0,i.queue.indexOf(e.id)),a=oS(n,s,o,e);a!==void 0&&xi(n,e,a.x,a.y)}}function bS(n,e,t){if(!Fd(n,e,t))return;const i=Gc(n,t.refineryId);if(t.timer>0){t.timer=t.timer-1|0;return}if(t.cargo<=0){i.occupantId===e.id&&(i.occupantId=-1),t.phase=He.SeekOre,t.oreCellX=-1,t.oreCellY=-1,t.pinnedRefinery!==1&&(t.refineryId=-1);return}const s=n.game.players[e.owner].economy,r=Math.min(1,t.cargo);(s.storageCapacity-s.oreStored|0)>=r?(s.oreStored=s.oreStored+r|0,t.cargo=t.cargo-r|0):(t.cargo=t.cargo-r|0,n.pushEvent({tick:n.tick,kind:Jr.SilosNeeded,detail:`p${e.owner} lost${r}`})),t.timer=gc}function TS(n){const e=n.rules.general.oreValuePerBail|0;if(!(e<=0))for(let t=0;t<n.players.length;t++){const i=n.game.players[t].economy;if(i.oreStored<=0)continue;const s=i.oreStored*e|0,r=n.players[t];r.credits=r.credits+s|0,i.oreStored=0}}function AS(n){const e=n.game.global;if(!n.rules.general.tiberiumGrows)return;const t=rS(n.rules.general.growthRateFx);if(e.oreGrowthTimer>0){e.oreGrowthTimer=e.oreGrowthTimer-1|0;return}n.rng.nextInt(0,1<<30),e.oreGrowthTimer=t-1|0;const i=e.oreByCell;for(let s=0;s<i.length;s++){const r=i[s];r>0&&r<sS&&(i[s]=r+1&65535)}}function wS(n,e){for(let t=0;t<n.players.length;t++){const i=n.players[t].credits-(e[t]??0)|0;if(i!==0){const s=i>0?"+":"";n.pushEvent({tick:n.tick,kind:Jr.CreditsChanged,detail:`p${t} ${s}${i}`})}}}const Vc=15,CS=60,RS=CS*Vc,hn=65536,IS=30,PS=1;function DS(n){return n===Oe.Building||n===Oe.Defense?PS:IS}const Es={ProductionStarted:"ProductionStarted",ProductionPaused:"ProductionPaused",ProductionComplete:"ProductionComplete",UnitReady:"UnitReady"};function LS(n,e,t=1,i=hn,s=hn){const r=BigInt(n|0),o=BigInt(e|0),a=BigInt(s|0),c=BigInt(hn);let l=r*o*BigInt(RS)*a,u=1000n*c*c;const f=t<1?1:t|0,d=BigInt(i|0);for(let _=0;_<f-1;_++)l*=d,u*=c;const m=(l+u/2n)/u,g=Number(m);return g<1?1:g|0}function Hu(n,e,t){return t<=0?n|0:Math.trunc(n*e/t)}function US(n,e,t){if(!t||e<=0)return hn;const i=n.general.lowPowerPenaltyModifierFx,s=Math.trunc(e*i/hn)|0;let r=hn-s|0;const o=n.general.minLowPowerProductionSpeedFx,a=n.general.maxLowPowerProductionSpeedFx;return r<o&&(r=o),r>a&&(r=a),r}function NS(n,e){const t=st(n,e);if(t!==void 0)return t.buildTimeMultiplierFx;const i=Ye(n,e);return i!==void 0?i.buildTimeMultiplierFx:hn}function Bd(n,e,t,i,s){const r=Hs(n,e,t).length,o=NS(n.rules,s);return LS(i,n.rules.general.buildSpeedFx,r,n.rules.general.multipleFactoryFx,o)}function bs(n,e){const t=new Set;for(const i of n.entities.valuesInOrder()){if(i.owner!==e||i.state===ge.Dead)continue;const s=je(n,i);s!==void 0&&t.add(vt(s.typeName))}return t}function Wc(n,e){for(const t of n){let i=!1;for(const s of t)if(e.has(vt(s))){i=!0;break}if(!i)return!1}return!0}function OS(n){switch(n){case Oe.Building:case Oe.Defense:return"building";case Oe.Infantry:return"infantry";case Oe.Vehicle:return"vehicle";default:return"none"}}function FS(n){return n.buildCat==="Combat"&&n.factoryKind==="none"}function ss(n,e){const t=st(n,e);if(t!==void 0)return FS(t)?Oe.Defense:Oe.Building;const i=Ye(n,e);if(i!==void 0)return i.isInfantry?Oe.Infantry:Oe.Vehicle}function Hs(n,e,t){const i=OS(t),s=[];for(const r of n.entities.valuesInOrder()){if(r.owner!==e||r.state===ge.Dead)continue;const o=je(n,r);o!==void 0&&o.factoryKind===i&&s.push(r)}return s}function BS(n,e,t){const i=Hs(n,e,t.kind);if(i.length!==0){if(t.primaryEntityId>=0){for(const s of i)if(s.id===t.primaryEntityId)return s}return i[0]}}function Xc(n,e){const t=st(n,e);if(t!==void 0)return t.cost;const i=Ye(n,e);if(i!==void 0)return i.cost}function kS(n,e){const t=st(n,e);if(t!==void 0)return t.prerequisites;const i=Ye(n,e);if(i!==void 0)return i.prerequisites}function HS(n,e,t){if(n.player(e)===void 0)return{ok:!1,reason:"bad-player"};const i=n.rules,s=ss(i,t);if(s===void 0)return{ok:!1,reason:"unknown-type"};if(Hs(n,e,s).length===0)return{ok:!1,reason:"no-factory"};const o=kS(i,t),a=bs(n,e);if(!Wc(o,a))return{ok:!1,reason:"prereq"};const c=n.game.players[e].production[s];if(c.items.length>=DS(s))return{ok:!1,reason:"queue-full"};const l=Xc(i,t),u=Bd(n,e,s,l,vt(t)),f={typeId:n.types.intern(vt(t)),remainingCost:l|0,ticksRemaining:u,charged:0,state:Ct.Queued};return c.items.push(f),n.pushEvent({tick:n.tick,kind:Es.ProductionStarted,detail:`p${e} ${vt(t)}`}),{ok:!0,reason:""}}function zS(n,e,t,i=0){const s=n.player(e);if(s===void 0)return{ok:!1,refunded:0,reason:"bad-player"};const r=n.game.players[e].production[t];if(r.items.length===0)return{ok:!1,refunded:0,reason:"empty-queue"};if(i<0||i>=r.items.length)return{ok:!1,refunded:0,reason:"bad-index"};const o=r.items[i],a=n.types.nameOf(o.typeId),l=(a!==void 0?Xc(n.rules,a)??0:0)-o.remainingCost|0;return l>0&&(s.credits=s.credits+l|0),a!==void 0&&o.state===Ct.Ready&&(t===Oe.Building||t===Oe.Defense)&&(vo(n,e).delete(vt(a)),Gd(n,e,vt(a))),r.items.splice(i,1),i===0&&(r.progressAccFx=0),{ok:!0,refunded:l<0?0:l,reason:""}}function GS(n,e,t,i,s){return n.player(e)===void 0?!1:(kd(n).set(Hd(e,t),{x:i|0,y:s|0}),!0)}function VS(n,e,t){const i=n.entities.get(t);if(i===void 0||i.owner!==e||i.state===ge.Dead)return!1;const s=je(n,i);if(s===void 0||s.factoryKind==="none")return!1;const r=WS(s.factoryKind);return r===void 0?!1:(n.game.players[e].production[r].primaryEntityId=t|0,!0)}function WS(n){switch(n){case"building":return Oe.Building;case"infantry":return Oe.Infantry;case"vehicle":return Oe.Vehicle;default:return}}const zu=new WeakMap;function kd(n){let e=zu.get(n);return e===void 0&&(e=new Map,zu.set(n,e)),e}function Hd(n,e){return`${n}:${e}`}function zd(n,e,t){return kd(n).get(Hd(e,t))}function XS(n,e){const t=je(n,e),i=t?.foundation.w??1,s=t?.foundation.h??1;return md(n,e.cellX,e.cellY,i,s)}function YS(n,e,t,i,s,r){const o=n.rules,a=Ye(o,t),c=oe>>1,l=n.allocEntityId(),u={id:l,typeId:n.types.intern(vt(t)),owner:e,cellX:i|0,cellY:s|0,posX:(i|0)*oe+c,posY:(s|0)*oe+c,facing:0,turretFacing:0,hp:a.strength|0,state:ge.Idle,spawnTick:n.tick,hasTarget:!1,targetX:0,targetY:0,path:[],pathIndex:0,arrivalDiversions:0,moveBudgetCarry:0,pathDockGoal:!1,moveSpeed:0,...ho()};n.entities.set(l,u),mo(n,u.cellX,u.cellY),a.isHarvester&&ks(n,l);const f=zd(n,e,r);if(f!==void 0){const d=an({x:f.x,y:f.y});let m=d.x,g=d.y;if(!cn(n,m,g)){const _=is(n,m,g,1,1);_!==void 0&&(m=_.x,g=_.y)}pn(n,u,m,g)}return u}function $S(n,e,t,i,s){if(t.items.length===0)return;const r=t.items[0],o=n.player(e),a=n.rules,c=n.types.nameOf(r.typeId);if(c===void 0)return;const l=Xc(a,c)??0,u=Bd(n,e,t.kind,l,c);if(r.state===Ct.Ready){Gu(n,e,t,c);return}const f=r.state===Ct.OnHold;if(Hs(n,e,t.kind).length===0){f||(r.state=Ct.OnHold,n.pushEvent({tick:n.tick,kind:Es.ProductionPaused,detail:`p${e} ${c} factory`}));return}const d=US(a,s,i);if(t.progressAccFx<hn&&(t.progressAccFx=t.progressAccFx+d|0),t.progressAccFx<hn)return;const m=r.charged<u?r.charged:u,g=r.charged+1<u?r.charged+1:u,_=Hu(l,m,u);let p=Hu(l,g,u)-_|0;const y=r.charged+1>=u;if(y&&(p=r.remainingCost|0),p>r.remainingCost&&(p=r.remainingCost|0),p<0&&(p=0),p>0&&o.credits<p){f||(r.state=Ct.OnHold,n.pushEvent({tick:n.tick,kind:Es.ProductionPaused,detail:`p${e} ${c} funds`}));return}t.progressAccFx=t.progressAccFx-hn|0,r.state=Ct.Building,p>0&&(o.credits=o.credits-p|0),r.remainingCost=r.remainingCost-p|0,r.charged=r.charged+1|0,r.ticksRemaining=u-r.charged>0?u-r.charged|0:0,y&&(r.ticksRemaining=0,r.remainingCost=0,r.charged=0,r.state=Ct.Ready,t.progressAccFx=0,Gu(n,e,t,c))}function Gu(n,e,t,i){if(st(n.rules,i)!==void 0){by(n,e,i),qS(n,e,i);return}const s=BS(n,e,t);if(s===void 0)return;const r=XS(n,s);if(r===void 0)return;const o=YS(n,e,i,r.x,r.y,t.kind);t.items.shift(),n.pushEvent({tick:n.tick,kind:Es.UnitReady,detail:`p${e} ${i} #${o.id}@${r.x},${r.y}`})}const vc=new WeakMap;function qS(n,e,t){let i=vc.get(n);i===void 0&&(i=new Set,vc.set(n,i));const s=`${e}:${vt(t)}`;i.has(s)||(i.add(s),n.pushEvent({tick:n.tick,kind:Es.ProductionComplete,detail:`p${e} ${vt(t)}`}))}function KS(n){Uy(n);for(let e=0;e<n.players.length;e++){const t=n.game.players[e],i=t.power.isLowPower,s=t.power.powerShortFx;for(let r=0;r<t.production.length;r++)$S(n,e,t.production[r],i,s)}}function Gd(n,e,t){const i=vc.get(n);i!==void 0&&i.delete(`${e}:${vt(t)}`)}function jS(n,e,t){const s=ss(n.rules,t)===Oe.Defense?Oe.Defense:Oe.Building,r=n.game.players[e].production[s],o=vt(t);for(let a=0;a<r.items.length;a++){const c=r.items[a];if(c.state===Ct.Ready&&n.types.nameOf(c.typeId)===o)return r.items.splice(a,1),Gd(n,e,o),!0}return!1}const Ts={UnitKilled:"UnitKilled",BuildingDestroyed:"BuildingDestroyed",UnitPromoted:"UnitPromoted",ShotFired:"ShotFired",ProjectileImpact:"ProjectileImpact"};function ZS(n,e,t,i,s,r){return`a=${n|0} t=${e|0} w=${t} x=${i|0} y=${s|0} f=${r|0}`}function JS(n,e,t){return`x=${n|0} y=${e|0} wh=${t}`}function xc(n,e){const t=je(n,e);return t===void 0?{x:e.posX,y:e.posY}:{x:e.posX+((t.foundation.w-2)*oe>>1)|0,y:e.posY+((t.foundation.h-2)*oe>>1)|0}}const yc=8,Vu=4096,QS=4096,Wu=4,eM=5;function tM(n,e){const t=eM;return(n.tick+e.id)%t===0}function nM(n,e){const t=n.types.nameOf(e.typeId);if(t===void 0)return 0;const i=je(n,e);if(i!==void 0)return Xu(i.armor);const s=Ye(n.rules,t);return s!==void 0?Xu(s.armor):0}function Xu(n){const e=n|0;return e<0?0:e>=Tu?Tu-1:e}function Eo(n,e){const t=n.types.nameOf(e.typeId);if(t===void 0)return;const i=je(n,e);if(i!==void 0)return wu(n.rules,i);const s=Ye(n.rules,t);return s!==void 0?wu(n.rules,s):void 0}function Yu(n,e){const t=n.types.nameOf(e.typeId);return t!==void 0?Ye(n.rules,t):void 0}function Yc(n,e){return e.state!==ge.Dead&&Eo(n,e)!==void 0}function bo(n,e){if(je(n,e)!==void 0)return!1;const t=n.types.nameOf(e.typeId);return(t!==void 0?Ye(n.rules,t):void 0)?.hasTurret===!0&&Eo(n,e)!==void 0}function Vd(n,e){return dd(e.posX-n.posX,e.posY-n.posY)}function Wd(n,e,t=Vu){const i=t>0?t:Vu,s=Fc(n.turretFacing,e);if((s<0?-s:s)<=i){n.turretFacing=e;return}n.turretFacing=fd(n.turretFacing,s<0?-i:i)}function iM(n,e){const t=Fc(n.turretFacing,e);return(t<0?-t:t)<=QS}function $c(n){n.turretFacing!==n.facing&&(n.turretFacing=n.facing)}function sM(n,e,t){const i=n.types.nameOf(e.typeId),r=(i!==void 0?Ye(n.rules,i):void 0)?.guardRangeLeptons??0;return r>0?r:t.rangeLeptons}function rM(n,e,t){const i=e!==void 0?e.versesByArmor[t]??100:100;return Math.trunc(n.damage*i/100)}function As(n,e,t){const i=Bs({x:n.posX,y:n.posY},{x:e.posX,y:e.posY}),s=t.rangeLeptons*t.rangeLeptons;if(i>s)return!1;if(t.minRangeLeptons>0){const r=t.minRangeLeptons*t.minRangeLeptons;if(i<=r)return!1}return!0}function Xd(n,e){return e.state===ge.Dead||e.id===n.id||e.owner<0?!1:e.owner!==n.owner}function oM(n,e){const t=n.types.nameOf(e.typeId);if(t===void 0)return 0;const i=je(n,e);return i!==void 0?i.cost:Ye(n.rules,t)?.cost??0}function aM(n,e,t,i){if(e<=Ji||i===void 0||!qr(e,i.vetHasFirepower,i.eliteHasFirepower))return t;const s=n.general.veteranCombatFx;return s<=0?t:kc(t,s)}function cM(n,e,t){const i=n.general.veteranRatioFx;if(i<=0||e<=0)return Ji;const s=kc(e,i),r=s*2;return t>=r?Bc:t>=s?hd:Ji}function lM(n,e,t){if(je(n,e)!==void 0)return;const i=n.types.nameOf(e.typeId),s=i!==void 0?Ye(n.rules,i):void 0;if(s===void 0||!Yc(n,e))return;e.veterancyPoints=e.veterancyPoints+t|0;const r=cM(n.rules,s.cost,e.veterancyPoints);r>e.veterancy&&(e.veterancy=r,n.pushEvent({tick:n.tick,kind:Ts.UnitPromoted,detail:`p${e.owner} #${e.id} -> ${r===Bc?"elite":"veteran"}`}),e.state===ge.Moving&&(e.moveSpeed=pd(n.rules,e.veterancy,Cd(n,e),s)))}function uM(n,e,t){const i=n.entities.get(e);if(i===void 0||i.state===ge.Dead)return;const s=oM(n,i),r=je(n,i),o=n.types.nameOf(i.typeId)??"?";if(r!==void 0?(n.pushEvent({tick:n.tick,kind:Ts.BuildingDestroyed,detail:`${o}#${e}@${i.cellX},${i.cellY} by #${t}`}),yy(n,e)):(n.pushEvent({tick:n.tick,kind:Ts.UnitKilled,detail:`${o}#${e} by #${t}`}),fM(n,e),Hc(n,i.cellX,i.cellY),i.state=ge.Dead,n.entities.delete(e)),dM(n,e),t>=0&&t!==e){const a=n.entities.get(t);a!==void 0&&a.state!==ge.Dead&&lM(n,a,s)}}function fM(n,e){const t=n.game.global;if(t.harvesters.get(e)!==void 0){for(const s of t.docks.values())s.occupantId===e&&(s.occupantId=-1),s.queue.length>0&&(s.queue=s.queue.filter(r=>r!==e));t.harvesters.delete(e)}}function dM(n,e){for(const t of n.entities.valuesInOrder())t.combatMode===Ht.Attack&&t.combatTargetId===e&&(t.combatMode=Ht.None,t.combatTargetId=-1,t.state===ge.Moving&&ut(t)),t.lastAttackerId===e&&(t.lastAttackerId=-1)}function hM(n,e,t,i){const s=ly(n.rules,i.warhead),r=nM(n,t),o=Yu(n,e),a=rM(i,s,r);let c=aM(n.rules,e.veterancy,a,o);const l=Yu(n,t);if(t.veterancy>Ji&&l!==void 0&&qr(t.veterancy,l.vetHasStronger,l.eliteHasStronger)){const _=n.rules.general.veteranArmorFx;_>0&&(c=Math.trunc(c*65536/_)|0)}const u=i.burst>0?i.burst:1,f=c*u|0;let d=i.rof>0?i.rof:1;if(e.veterancy>Ji&&o!==void 0&&qr(e.veterancy,o.vetHasRof,o.eliteHasRof)){const _=n.rules.general.veteranRofFx;_>0&&(d=Math.trunc((d*_+32768)/65536)|0,d<1&&(d=1))}e.weaponCooldown=d;const m=xc(n,e);n.pushEvent({tick:n.tick,kind:Ts.ShotFired,detail:ZS(e.id,t.id,i.name,m.x,m.y,e.turretFacing)});const g=xc(n,t);n.pushEvent({tick:n.tick,kind:Ts.ProjectileImpact,detail:JS(g.x,g.y,s?.name??"")}),!(f<=0)&&(t.hp=t.hp-f|0,t.lastAttackerId=e.id,t.hp<=0&&uM(n,t.id,e.id))}function Yd(n,e,t){const i=t*t;let s,r=0;for(const o of n.entities.valuesInOrder()){if(!Xd(e,o))continue;const a=Bs({x:e.posX,y:e.posY},{x:o.posX,y:o.posY});a>i||(s===void 0||a<r)&&(s=o,r=a)}return s}function pM(n,e,t,i){if(n.player(e)===void 0)return{ok:!1,reason:"bad-player"};const s=n.entities.get(t);if(s===void 0)return{ok:!1,reason:"no-entity"};if(s.owner!==e)return{ok:!1,reason:"not-owner"};if(s.state===ge.Dead)return{ok:!1,reason:"dead"};if(!Yc(n,s))return{ok:!1,reason:"unarmed"};if(i===t)return{ok:!1,reason:"self"};const r=n.entities.get(i);return r===void 0?{ok:!1,reason:"no-target"}:r.state===ge.Dead?{ok:!1,reason:"target-dead"}:r.owner===s.owner?{ok:!1,reason:"friendly"}:r.owner>=0&&r.owner!==e&&!xo(n,e,r.cellX,r.cellY)?{ok:!1,reason:"fogged"}:(s.combatMode=Ht.Attack,s.combatTargetId=i,ut(s),{ok:!0,reason:""})}function mM(n,e,t,i,s){if(n.player(e)===void 0)return{ok:!1,reason:"bad-player"};const r=n.entities.get(t);return r===void 0?{ok:!1,reason:"no-entity"}:r.owner!==e?{ok:!1,reason:"not-owner"}:r.state===ge.Dead?{ok:!1,reason:"dead"}:je(n,r)!==void 0?{ok:!1,reason:"immovable"}:Yc(n,r)?(r.combatMode=Ht.AttackMove,r.combatTargetId=-1,pn(n,r,i|0,s|0)||(r.hasTarget=!0,r.targetX=(i|0)*256+128,r.targetY=(s|0)*256+128),{ok:!0,reason:""}):{ok:!1,reason:"unarmed"}}function gM(n){n.combatMode=Ht.None,n.combatTargetId=-1,n.leashX=-1,n.leashY=-1}function _M(n,e,t){const i=n.entities.get(t);return i===void 0||i.owner!==e?!1:(i.combatMode=Ht.None,i.combatTargetId=-1,ut(i),fS(n,t),!0)}function vM(n){const e=[];for(const t of n.entities.valuesInOrder())e.push(t.id);for(let t=0;t<e.length;t++){const i=n.entities.get(e[t]);i!==void 0&&(i.weaponCooldown>0&&(i.weaponCooldown=i.weaponCooldown-1|0),bo(n,i)||$c(i))}for(let t=0;t<e.length;t++){const i=n.entities.get(e[t]);if(i===void 0||i.state===ge.Dead)continue;const s=Eo(n,i);if(s!==void 0)switch(i.combatMode){case Ht.Attack:xM(n,i,s);break;case Ht.AttackMove:yM(n,i,s);break;default:SM(n,i,s);break}}}function xM(n,e,t){const i=n.entities.get(e.combatTargetId);if(i===void 0||i.state===ge.Dead||i.owner===e.owner){e.combatMode=Ht.None,e.combatTargetId=-1,e.state===ge.Moving&&ut(e),eo(n,e);return}if(ws(n,e,i),As(e,i,t)){if(e.state===ge.Moving&&!AM(n,e,i,t))return;Cs(n,e,i,t);return}je(n,e)===void 0&&bM(n,e,i,t)}function yM(n,e,t){const i=Yd(n,e,t.rangeLeptons);if(i!==void 0){e.state===ge.Moving&&ut(e),ws(n,e,i),As(e,i,t)&&Cs(n,e,i,t);return}if(eo(n,e),e.state!==ge.Moving){let s=an({x:e.targetX,y:e.targetY});if(!cn(n,s.x,s.y)){const r=is(n,s.x,s.y,1,1);r!==void 0&&(s=r,e.targetX=r.x*oe+(oe>>1),e.targetY=r.y*oe+(oe>>1))}e.cellX===s.x&&e.cellY===s.y?(e.combatMode=Ht.None,e.hasTarget=!1):pn(n,e,s.x,s.y)||(e.combatMode=Ht.None,e.hasTarget=!1)}}function SM(n,e,t){if(e.state===ge.Moving){const o=$u(n,e);if(o!==void 0&&As(e,o,t)){ws(n,e,o),Cs(n,e,o,t);return}eo(n,e);return}const i=sM(n,e,t),s=$u(n,e);let r=s!==void 0&&MM(e,s,i)?s:void 0;if(r===void 0&&tM(n,e)&&(r=Yd(n,e,i)),r!==void 0){ws(n,e,r),As(e,r,t)&&Cs(n,e,r,t),e.leashX>=0&&qd(e);return}if(s!==void 0&&je(n,e)===void 0){EM(n,e,s);return}e.leashX>=0&&$d(n,e),eo(n,e)}function $u(n,e){if(e.lastAttackerId<0)return;const t=n.entities.get(e.lastAttackerId);if(t===void 0||t.state===ge.Dead||!Xd(e,t)){e.lastAttackerId=-1;return}return t}function MM(n,e,t){return Bs({x:n.posX,y:n.posY},{x:e.posX,y:e.posY})<=t*t}function EM(n,e,t){e.leashX<0&&(e.leashX=e.cellX,e.leashY=e.cellY);const i=Eo(n,e);if(ws(n,e,t),As(e,t,i)){e.state===ge.Moving&&ut(e),Cs(n,e,t,i);return}const s=Math.abs(t.cellX-e.leashX),r=Math.abs(t.cellY-e.leashY),o=s>=r?s:r,a=Math.trunc(i.rangeLeptons/oe);if(o>Wu+a){e.lastAttackerId=-1,$d(n,e);return}const c=Math.abs(e.cellX-e.leashX),l=Math.abs(e.cellY-e.leashY);if((c>=l?c:l)>=Wu){e.state===ge.Moving&&ut(e);return}Kd(n,e,t.cellX,t.cellY)}function $d(n,e){const t=e.leashX,i=e.leashY;qd(e),!(t<0)&&(e.cellX===t&&e.cellY===i||je(n,e)===void 0&&pn(n,e,t,i))}function qd(n){n.leashX=-1,n.leashY=-1}function ws(n,e,t){bo(n,e)?Wd(e,Vd(e,t),zc(n,e)):$c(e)}function eo(n,e){bo(n,e)?Wd(e,e.facing,zc(n,e)):$c(e)}function Cs(n,e,t,i){if(e.weaponCooldown>0)return;const s=je(n,e);s!==void 0&&s.powered&&n.game.players[e.owner].power.isLowPower||bo(n,e)&&!iM(e,Vd(e,t))||hM(n,e,t,i)}function Kd(n,e,t,i){const s=e.hasTarget?an({x:e.targetX,y:e.targetY}):void 0;e.state===ge.Moving&&s!==void 0&&s.x===t&&s.y===i&&n.tick%yc!==0||pn(n,e,t,i)}const qu=16;function qc(n,e,t,i){const s=oe>>1,r=n*oe+s-t.posX,o=e*oe+s-t.posY,a=r*r+o*o;return!(a>i.rangeLeptons*i.rangeLeptons||i.minRangeLeptons>0&&a<=i.minRangeLeptons*i.minRangeLeptons)}function jd(n,e,t,i){const s=je(n,t),r=s?.foundation.w??1,o=s?.foundation.h??1,a=t.cellX,c=t.cellY,l=a+r-1,u=c+o-1,f=Math.trunc(i.rangeLeptons/oe),d=f+1<1?1:f+1,m=[];for(let g=1;g<=d;g++){const _=a-g,h=c-g,p=l+g,y=u+g;for(let x=h;x<=y;x++)for(let b=_;b<=p;b++){if(b>=_+1&&b<=p-1&&x>=h+1&&x<=y-1||!cn(n,b,x)||!qc(b,x,t,i))continue;const w=b*oe+(oe>>1)-e.posX,T=x*oe+(oe>>1)-e.posY;m.push({x:b,y:x,distSq:w*w+T*T,idx:x*n.width+b})}}return m.sort((g,_)=>g.distSq!==_.distSq?g.distSq-_.distSq:g.idx-_.idx),m}function bM(n,e,t,i){if(cn(n,t.cellX,t.cellY)){Kd(n,e,t.cellX,t.cellY);return}if(e.state===ge.Moving&&e.hasTarget){const o=an({x:e.targetX,y:e.targetY});if(cn(n,o.x,o.y)&&qc(o.x,o.y,t,i)&&n.tick%yc!==0)return}else if((n.tick+e.id)%yc!==0)return;const s=jd(n,e,t,i),r=s.length<qu?s.length:qu;for(let o=0;o<r;o++){const a=s[o];if(pn(n,e,a.x,a.y))return}}const Ku=8,TM=4;function AM(n,e,t,i){if(po(n,e.cellX,e.cellY)<=1)return ut(e),!0;if(e.hasTarget){const s=an({x:e.targetX,y:e.targetY});if((s.x!==e.cellX||s.y!==e.cellY)&&cn(n,s.x,s.y)&&!Zn(n,s.x,s.y)&&qc(s.x,s.y,t,i))return!1}if(e.arrivalDiversions<TM){const r=jd(n,e,t,i).filter(o=>!Zn(n,o.x,o.y));if(r.length>0){const o=r.length<Ku?r.length:Ku,a=r[e.id%o],c=e.arrivalDiversions;if(pn(n,e,a.x,a.y))return e.arrivalDiversions=c+1|0,!1}}return ut(e),!0}const ju={PlayerDefeated:"PlayerDefeated",MatchOver:"MatchOver"};function wM(n,e,t){return e.owner!==t||e.state===ge.Dead?!1:je(n,e)!==void 0}function CM(n,e,t){if(e.owner!==t||e.state===ge.Dead||je(n,e)!==void 0)return!1;const i=n.types.nameOf(e.typeId);if(i===void 0)return!1;const s=Ye(n.rules,i);return s!==void 0&&s.deploysInto!==void 0&&s.deploysInto!==""}function Zu(n,e){for(const t of n.entities.valuesInOrder())if(wM(n,t,e)||CM(n,t,e))return!0;return!1}function RM(n){const e=n.game.players;for(let r=0;r<e.length;r++){const o=e[r];o.defeated||(!o.established&&Zu(n,r)&&(o.established=!0),o.established&&!Zu(n,r)&&(o.defeated=!0,n.pushEvent({tick:n.tick,kind:ju.PlayerDefeated,detail:`p${r}`})))}const t=n.game.global;if(t.matchOver)return;let i=0,s=-1;for(let r=0;r<e.length;r++)e[r].defeated||(i++,s=r);e.length>=2&&i<=1&&(t.matchOver=!0,t.winner=i===1?s:-1,n.pushEvent({tick:n.tick,kind:ju.MatchOver,detail:`winner=${t.winner}`}))}function Zd(n,e){const t=n.game.players[e];return t!==void 0&&t.defeated}const IM=function(){},PM=function(e){KS(e)},DM=function(e){dS(e)},LM=function(e){for(const t of e.entities.valuesInOrder())tS(e,t)},UM=function(e){vM(e)},NM=function(e){Cy(e)},OM=function(e){RM(e)},Ju=[IM,PM,DM,LM,UM,NM,OM];function FM(n){for(let e=0;e<Ju.length;e++)Ju[e](n)}var ie;(function(n){n.Noop="Noop",n.SpawnEntity="SpawnEntity",n.MoveEntity="MoveEntity",n.SetCredits="SetCredits",n.DeployEntity="DeployEntity",n.PlaceBuilding="PlaceBuilding",n.StartProduction="StartProduction",n.CancelProduction="CancelProduction",n.SetRallyPoint="SetRallyPoint",n.SetPrimary="SetPrimary",n.Harvest="Harvest",n.AttackEntity="AttackEntity",n.AttackMove="AttackMove",n.Stop="Stop"})(ie||(ie={}));function BM(n,e){return n.playerIndex!==e.playerIndex?n.playerIndex-e.playerIndex:n.orderIndex-e.orderIndex}function kM(n){return[...n].sort(BM)}function HM(n,e){const t=[];let i=0;for(;i<n.length;){let s=i+1;const r=n[i];for(;s<n.length&&n[s].playerIndex===r.playerIndex&&n[s].orderIndex===r.orderIndex;)s++;if(s-i===1)t.push(r);else if(e)for(let o=i;o<s;o++)e(n[o]);i=s}return t}function zM(n){const e=new Map,t=[];for(const i of n){const s=e.get(i.playerIndex)??0;e.set(i.playerIndex,s+1),t.push({...i,orderIndex:s})}return t}function nt(n,e,t){n.pushEvent({tick:n.tick,kind:`reject:${e}`,detail:t})}function GM(n,e){if(e.kind!==ie.Noop&&Zd(n,e.playerIndex)){nt(n,"defeated",`p${e.playerIndex} order ${e.kind} rejected (defeated)`);return}switch(e.kind){case ie.Noop:return;case ie.SpawnEntity:WM(n,e);return;case ie.MoveEntity:XM(n,e);return;case ie.SetCredits:$M(n,e);return;case ie.DeployEntity:qM(n,e);return;case ie.PlaceBuilding:KM(n,e);return;case ie.StartProduction:jM(n,e);return;case ie.CancelProduction:ZM(n,e);return;case ie.SetRallyPoint:JM(n,e);return;case ie.SetPrimary:QM(n,e);return;case ie.Harvest:eE(n,e);return;case ie.AttackEntity:tE(n,e);return;case ie.AttackMove:nE(n,e);return;case ie.Stop:iE(n,e);return;default:{nt(n,"unknown",`unknown order kind ${String(e.kind)}`);return}}}function ei(n,e){return n.player(e)!==void 0}function VM(n,e,t){const i=st(n.rules,e);if(i!==void 0)return i.strength;const s=Ye(n.rules,e);return s!==void 0?s.strength:t}function WM(n,e){if(!ei(n,e.playerIndex)){nt(n,"spawn",`bad player ${e.playerIndex}`);return}if(!n.inBounds(e.cellX,e.cellY)){nt(n,"spawn",`out-of-bounds cell ${e.cellX},${e.cellY}`);return}const t=VM(n,e.typeName,e.hp|0);let i=e.hp|0;i>t&&(i=t),i<1&&(i=1);const s=oe>>1,r=n.allocEntityId(),o={id:r,typeId:n.types.intern(e.typeName),owner:e.playerIndex,cellX:e.cellX|0,cellY:e.cellY|0,posX:(e.cellX|0)*oe+s,posY:(e.cellY|0)*oe+s,facing:Zi(e.facing),turretFacing:Zi(e.facing),hp:i,state:ge.Idle,spawnTick:n.tick,hasTarget:!1,targetX:0,targetY:0,path:[],pathIndex:0,arrivalDiversions:0,moveBudgetCarry:0,pathDockGoal:!1,moveSpeed:0,...ho()};n.entities.set(r,o),je(n,o)===void 0&&mo(n,o.cellX,o.cellY)}function XM(n,e){const t=n.entities.get(e.entityId);if(t===void 0){nt(n,"move",`no entity ${e.entityId}`);return}if(t.owner!==e.playerIndex){nt(n,"move",`entity ${e.entityId} not owned by player ${e.playerIndex}`);return}if(t.state===ge.Dead){nt(n,"move",`entity ${e.entityId} is dead`);return}if(je(n,t)!==void 0){nt(n,"move",`entity ${e.entityId} is a building (immovable)`);return}uS(n,e.entityId),gM(t);const i=an({x:e.targetX|0,y:e.targetY|0});YM(n,t,i.x,i.y)||nt(n,"move",`entity ${e.entityId}: no path to ${i.x},${i.y}`)}function YM(n,e,t,i){if(pn(n,e,t,i))return!0;const s=is(n,t,i,1,1);return s===void 0?!1:pn(n,e,s.x,s.y)}function $M(n,e){const t=n.player(e.playerIndex);if(t===void 0){nt(n,"setCredits",`bad player ${e.playerIndex}`);return}t.credits=e.credits|0}function qM(n,e){if(!ei(n,e.playerIndex)){nt(n,"deploy",`bad player ${e.playerIndex}`);return}const t=My(n,e.playerIndex,e.entityId);if(!t.ok){nt(n,"deploy",`entity ${e.entityId}: ${t.reason}`);return}const i=n.entities.get(t.buildingId);i!==void 0&&Ud(n,e.playerIndex,i)}function KM(n,e){if(!ei(n,e.playerIndex)){nt(n,"place",`bad player ${e.playerIndex}`);return}const t=Ey(n,e.playerIndex,e.typeName,e.cellX,e.cellY);if(!t.ok){nt(n,"place",`p${e.playerIndex} ${e.typeName}@${e.cellX},${e.cellY}: ${t.reason}`);return}jS(n,e.playerIndex,e.typeName);const i=n.entities.get(t.buildingId);i!==void 0&&Ud(n,e.playerIndex,i)}function jM(n,e){if(!ei(n,e.playerIndex)){nt(n,"startProduction",`bad player ${e.playerIndex}`);return}const t=HS(n,e.playerIndex,e.typeName);t.ok||nt(n,"startProduction",`p${e.playerIndex} ${e.typeName}: ${t.reason}`)}function ZM(n,e){if(!ei(n,e.playerIndex)){nt(n,"cancelProduction",`bad player ${e.playerIndex}`);return}const t=Jd(e.queueKind);if(t===void 0){nt(n,"cancelProduction",`bad queueKind ${e.queueKind}`);return}const i=zS(n,e.playerIndex,t,e.itemIndex|0);i.ok||nt(n,"cancelProduction",`p${e.playerIndex} q${e.queueKind}[${e.itemIndex}]: ${i.reason}`)}function JM(n,e){if(!ei(n,e.playerIndex)){nt(n,"setRallyPoint",`bad player ${e.playerIndex}`);return}const t=Jd(e.queueKind);if(t===void 0){nt(n,"setRallyPoint",`bad queueKind ${e.queueKind}`);return}GS(n,e.playerIndex,t,e.leptonX|0,e.leptonY|0)}function QM(n,e){if(!ei(n,e.playerIndex)){nt(n,"setPrimary",`bad player ${e.playerIndex}`);return}VS(n,e.playerIndex,e.entityId)||nt(n,"setPrimary",`entity ${e.entityId} not an owned factory`)}function eE(n,e){if(!ei(n,e.playerIndex)){nt(n,"harvest",`bad player ${e.playerIndex}`);return}const t=lS(n,e.playerIndex,e.entityId,e.cellX,e.cellY,(e.refineryId??-1)|0);t.ok||nt(n,"harvest",`entity ${e.entityId}: ${t.reason}`)}function tE(n,e){const t=pM(n,e.playerIndex,e.entityId,e.targetId);t.ok||nt(n,"attack",`entity ${e.entityId} -> ${e.targetId}: ${t.reason}`)}function nE(n,e){const t=mM(n,e.playerIndex,e.entityId,e.targetX,e.targetY);t.ok||nt(n,"attackMove",`entity ${e.entityId} -> ${e.targetX},${e.targetY}: ${t.reason}`)}function iE(n,e){_M(n,e.playerIndex,e.entityId)||nt(n,"stop",`entity ${e.entityId} not owned by player ${e.playerIndex}`)}function Jd(n){const e=n|0;if(e>=0&&e<Md)return e}function Qd(n,e){const t=HM(kM(e),i=>nt(n,"duplicate-order",`p${i.playerIndex} orderIndex ${i.orderIndex} kind ${i.kind} (duplicate key)`));for(let i=0;i<t.length;i++)GM(n,t[i]);return FM(n),n.tick=n.tick+1|0,n}const Qu=(1n<<32n)-1n;function ef(n,e){const t=BigInt(e);n.writeU32(Number(t&Qu)),n.writeU32(Number(t>>32n&Qu))}function sE(n,e){n.writeI32(e.id),n.writeI32(e.typeId),n.writeI32(e.owner),n.writeI32(e.cellX),n.writeI32(e.cellY),n.writeI32(e.posX),n.writeI32(e.posY),n.writeI32(e.facing),n.writeI32(e.turretFacing),n.writeI32(e.spawnTick),n.writeI32(e.hp),n.writeI32(e.state),n.writeI32(e.hasTarget?1:0),n.writeI32(e.targetX),n.writeI32(e.targetY),n.writeI32(e.moveSpeed),n.writeU32(e.path.length);for(let t=0;t<e.path.length;t++)n.writeI32(e.path[t]);n.writeI32(e.pathIndex),n.writeI32(e.arrivalDiversions),n.writeI32(e.moveBudgetCarry),n.writeU32(e.pathDockGoal?1:0),n.writeI32(e.combatMode),n.writeI32(e.combatTargetId),n.writeI32(e.weaponCooldown),n.writeI32(e.veterancy),n.writeI32(e.veterancyPoints),n.writeI32(e.lastAttackerId),n.writeI32(e.leashX),n.writeI32(e.leashY)}function rE(n,e){n.writeI32(e.index),n.writeI32(e.credits),n.writeI32(e.powerProduced),n.writeI32(e.powerDrained)}function oE(n,e){n.writeI32(e.kind),n.writeI32(e.primaryEntityId),n.writeI32(e.progressAccFx),n.writeU32(e.items.length);for(let t=0;t<e.items.length;t++){const i=e.items[t];n.writeI32(i.typeId),n.writeI32(i.remainingCost),n.writeI32(i.ticksRemaining),n.writeI32(i.charged),n.writeI32(i.state)}}function aE(n,e){n.writeI32(e.economy.oreStored),n.writeI32(e.economy.storageCapacity),n.writeI32(e.power.produced),n.writeI32(e.power.drained),n.writeI32(e.power.isLowPower?1:0),n.writeI32(e.power.powerShortFx),n.writeU32(e.production.length);for(let t=0;t<e.production.length;t++)oE(n,e.production[t]);n.writeU32(e.fog.explored.length);for(let t=0;t<e.fog.explored.length;t++)n.writeU32(e.fog.explored[t]);for(let t=0;t<e.fog.visible.length;t++)n.writeU32(e.fog.visible[t]);n.writeI32(e.established?1:0),n.writeI32(e.defeated?1:0)}function cE(n,e){n.writeI32(e.entityId),n.writeI32(e.phase),n.writeI32(e.cargo),n.writeI32(e.oreCellX),n.writeI32(e.oreCellY),n.writeI32(e.refineryId),n.writeI32(e.timer),n.writeI32(e.directedCellX),n.writeI32(e.directedCellY),n.writeI32(e.lastFailedOreCell),n.writeI32(e.seekFailures),n.writeI32(e.pinnedRefinery)}function lE(n,e){n.writeI32(e.refineryId),n.writeI32(e.occupantId),n.writeU32(e.queue.length);for(let t=0;t<e.queue.length;t++)n.writeI32(e.queue[t])}function uE(n,e){n.writeI32(e.width),n.writeI32(e.height);for(let s=0;s<e.occupancy.length;s++)n.writeU32(e.occupancy[s]);for(let s=0;s<e.oreByCell.length;s++)n.writeU32(e.oreByCell[s]);for(let s=0;s<e.unitOccupancy.length;s++)n.writeU32(e.unitOccupancy[s]);const t=yu(e.harvesters);n.writeU32(t.length);for(let s=0;s<t.length;s++)cE(n,e.harvesters.get(t[s]));const i=yu(e.docks);n.writeU32(i.length);for(let s=0;s<i.length;s++)lE(n,e.docks.get(i[s]));n.writeI32(e.oreGrowthTimer),n.writeI32(e.matchOver?1:0),n.writeI32(e.winner)}function tf(n){const e=Oc.create();e.writeI32(n.tick);const t=n.rng.serialize();e.writeStr(t.kind),ef(e,t.state),ef(e,t.inc),e.writeI32(n.peekNextEntityId());const i=n.types.entries();e.writeU32(i.length);for(let r=0;r<i.length;r++)e.writeStr(i[r]);e.writeU32(n.players.length);for(let r=0;r<n.players.length;r++)rE(e,n.players[r]);e.writeU32(n.entities.size);for(const r of n.entities.valuesInOrder())sE(e,r);e.writeI32(n.width),e.writeI32(n.height);for(let r=0;r<n.terrain.length;r++)e.writeByte(n.terrain[r]);const s=n.game.players;e.writeU32(s.length);for(let r=0;r<s.length;r++)aE(e,s[r]);return uE(e,n.game.global),e.digest()}ie.Noop+"",ie.SpawnEntity+"",ie.MoveEntity+"",ie.SetCredits+"",ie.DeployEntity+"",ie.PlaceBuilding+"",ie.StartProduction+"",ie.CancelProduction+"",ie.SetRallyPoint+"",ie.SetPrimary+"",ie.Harvest+"",ie.AttackEntity+"",ie.AttackMove+"",ie.Stop+"";ie.Noop,ie.SpawnEntity,ie.MoveEntity,ie.SetCredits,ie.DeployEntity,ie.PlaceBuilding,ie.StartProduction,ie.CancelProduction,ie.SetRallyPoint,ie.SetPrimary,ie.Harvest,ie.AttackEntity,ie.AttackMove,ie.Stop;function To(n){return n.state!==ge.Dead}function Ao(n,e){return n.types.nameOf(e.typeId)??""}function gn(n,e,t){const i=Ao(n,t);return i===""?void 0:st(e,i)}function eh(n,e,t){const i=Ao(n,t);return i===""?void 0:Ye(e,i)}function rs(n,e){const t=[];for(const i of n.entities.valuesInOrder())i.owner===e&&To(i)&&t.push(i);return t}function mn(n,e,t){return rs(n,t).filter(i=>gn(n,e,i)!==void 0)}function th(n,e,t){return rs(n,t).filter(i=>gn(n,e,i)===void 0)}function fE(n,e,t){const i=t.toUpperCase();let s=0;for(const r of n.entities.valuesInOrder())r.owner!==e||!To(r)||Ao(n,r).toUpperCase()===i&&s++;return s}function wo(n,e,t){for(const i of n.entities.valuesInOrder()){if(i.owner!==t||!To(i))continue;if(gn(n,e,i)?.isConYard===!0)return i}}function to(n,e,t){let i=0,s=0,r=0;for(const o of mn(n,e,t))i+=o.posX,s+=o.posY,r++;if(r!==0)return{x:Math.trunc(i/r),y:Math.trunc(s/r)}}const dE={name:"easy",harvestersPerRefinery:1,powerMargin:50,creditReserve:1500,squadSizeMulNum:1,squadSizeMulDen:2,attackCadenceTicks:120,retreatStrengthPct:60,defenseRadiusCells:8,defenseTarget:1,maxFactoriesEach:1,throttleK:30},nh={name:"normal",harvestersPerRefinery:2,powerMargin:100,creditReserve:1e3,squadSizeMulNum:1,squadSizeMulDen:1,attackCadenceTicks:75,retreatStrengthPct:45,defenseRadiusCells:10,defenseTarget:2,maxFactoriesEach:1,throttleK:15},hE={name:"hard",harvestersPerRefinery:3,powerMargin:150,creditReserve:500,squadSizeMulNum:3,squadSizeMulDen:2,attackCadenceTicks:45,retreatStrengthPct:30,defenseRadiusCells:14,defenseTarget:4,maxFactoriesEach:2,throttleK:8};function pE(n){switch(n.toLowerCase()){case"easy":return dE;case"hard":return hE;default:return nh}}const mE=[{type:"NAPOWR",role:"power"},{type:"NAREFN",role:"refinery"},{type:"NAHAND",role:"barracks"},{type:"NAWEAP",role:"warfactory"},{type:"NARADR",role:"radar"},{type:"NALASR",role:"defense"}],gE=12;function _E(){let n=-1;return{name:"baseBuilder",onTick(e){const t=[],i=vE(e);i&&t.push(i),t.push(...xE(e));const s=Math.max(1,e.difficulty.throttleK);if(e.world.tick-n>=s){n=e.world.tick;const r=EE(e);r&&t.push(r)}return t}}}function vE(n){const{world:e,rules:t,playerIndex:i}=n;if(wo(e,t,i)===void 0)for(const s of rs(e,i)){const r=Ye(t,e.types.nameOf(s.typeId)??"");if(r?.deploysInto!==void 0&&r.deploysInto!==""&&st(t,r.deploysInto)?.isConYard===!0)return{kind:ie.DeployEntity,playerIndex:i,entityId:s.id}}}function xE(n){const{world:e,rules:t,playerIndex:i}=n,s=vo(e,i);if(s.size===0)return[];const r=[],o=[...s].sort();for(const a of o){const c=st(t,a);if(c===void 0)continue;const l=yE(n,c);l&&r.push({kind:ie.PlaceBuilding,playerIndex:i,typeName:c.typeName,cellX:l.x,cellY:l.y})}return r}function yE(n,e){const{world:t,rules:i,playerIndex:s}=n,r=wo(t,i,s)??mn(t,i,s)[0];if(r===void 0)return;const o=gn(t,i,r),a=o?.foundation.w??1,c=o?.foundation.h??1,l=r.cellX,u=r.cellY,f=l+a-1,d=u+c-1;for(let m=1;m<=gE;m++){const g=l-m,_=u-m,h=f+m,p=d+m;for(let y=_;y<=p;y++)for(let x=g;x<=h;x++){if(x>=g+1&&x<=h-1&&y>=_+1&&y<=p-1||SE(n,e,x,y)||e.isRefinery&&ME(n,e,x,y))continue;if(Vi(t,s,e.typeName,x,y).ok)return{x,y}}}}function SE(n,e,t,i){const{world:s,rules:r,playerIndex:o}=n,a=e.foundation.w,c=e.foundation.h;for(const l of mn(s,r,o)){const u=gn(s,r,l);if(u===void 0||!u.isRefinery)continue;const f=Mo(u,l.cellX,l.cellY);if(t<=f.x+1&&t+a-1>=f.x-1&&i<=f.y+1&&i+c-1>=f.y-1)return!0}return!1}function ME(n,e,t,i){const{world:s}=n,r=s.game.global.occupancy,o=s.width,a=Mo(e,t,i),c=t+e.foundation.w-1,l=i+e.foundation.h-1;for(let u=-1;u<=1;u++)for(let f=-1;f<=1;f++){if(f===0&&u===0)continue;const d=a.x+f,m=a.y+u;if(!(d>=t&&d<=c&&m>=i&&m<=l)&&!(!s.inBounds(d,m)||!s.isPassable(d,m))&&r[m*o+d]===0)return!1}return!0}function EE(n){const{world:e,rules:t,playerIndex:i}=n;if(wo(e,t,i)===void 0)return;const s=bs(e,i);for(const r of mE){const o=st(t,r.type);if(o===void 0||!TE(n,r,s)||!Wc(o.prerequisites,s))continue;const a=ss(t,o.typeName);if(!(a!==Oe.Building&&a!==Oe.Defense)&&!bE(e,i,a))return{kind:ie.StartProduction,playerIndex:i,typeName:o.typeName}}}function bE(n,e,t){const i=n.game.players[e]?.production[t];return i===void 0?!1:i.items.some(s=>s.state===Ct.Building||s.state===Ct.Ready||s.state===Ct.OnHold||s.state===Ct.Queued)}function TE(n,e,t){const{world:i,rules:s,playerIndex:r,difficulty:o}=n,a=Math.max(1,o.maxFactoriesEach);switch(e.role){case"power":return CE(i,r,o.powerMargin);case"refinery":return RE(n);case"barracks":return Rs(i,s,r,"barracks")<a;case"warfactory":return Rs(i,s,r,"warfactory")<a;case"radar":return!t.has(e.type.toUpperCase())&&st(s,e.type)!==void 0?fE(i,r,e.type)===0:!1;case"defense":return AE(n,e.type)}}function AE(n,e){const{world:t,rules:i,playerIndex:s,difficulty:r}=n,o=r.defenseTarget|0;return o<=0||st(i,e)===void 0||Rs(t,i,s,"barracks")===0?!1:wE(t,i,s)<o}function wE(n,e,t){let i=0;for(const s of mn(n,e,t)){const r=gn(n,e,s);if(r===void 0||r.isConYard||r.isRefinery||r.factoryKind!=="none")continue;((r.primaryWeapon??"")!==""||(r.secondaryWeapon??"")!=="")&&i++}return i}function CE(n,e,t){const i=n.game.players[e]?.power;return i===void 0?!1:i.produced-i.drained<t}function RE(n){const{world:e,rules:t,playerIndex:i,difficulty:s}=n,r=Rs(e,t,i,"refinery");if(r===0)return!0;const o=ih(e,t,i),a=Math.max(1,s.harvestersPerRefinery);return r<3&&o>=r*a}function ih(n,e,t){let i=0;for(const s of rs(n,t))Ye(e,n.types.nameOf(s.typeId)??"")?.isHarvester===!0&&i++;return i}function Rs(n,e,t,i){let s=0;for(const r of mn(n,e,t)){const o=gn(n,e,r);o!==void 0&&(i==="refinery"&&o.isRefinery||i==="barracks"&&o.factoryKind==="infantry"||i==="warfactory"&&o.factoryKind==="vehicle")&&s++}return s}function IE(n){let e=-1;return{name:"unitBuilder",onTick(t){const i=Math.max(1,t.difficulty.throttleK);if(t.world.tick-e<i)return[];e=t.world.tick;const s=PE(t);if(s)return[s];const r=DE(t,n);return r?[r]:[]}}}function PE(n){const{world:e,rules:t,playerIndex:i,difficulty:s}=n,r=t.general.harvesterUnit;if(r==="")return;const o=Ye(t,r);if(o===void 0)return;const a=Rs(e,t,i,"refinery");if(a===0)return;const c=a*Math.max(1,s.harvestersPerRefinery);if(!(ih(e,t,i)+rh(e,t,i,r)>=c)&&sh(n,o))return{kind:ie.StartProduction,playerIndex:i,typeName:o.typeName}}function DE(n,e){const{world:t,rules:i,playerIndex:s,difficulty:r}=n,o=e.plan().composition;if(o===null)return;const a=t.players[s]?.credits??0;if(a<=r.creditReserve)return;const c=[...o.keys()].sort();for(const l of c){const u=o.get(l)??0,f=Ye(i,l);if(f===void 0)continue;const d=UE(t,s,l),m=rh(t,i,s,l);if(!(d+m>=u)&&sh(n,f)&&!(a-f.cost<r.creditReserve))return{kind:ie.StartProduction,playerIndex:s,typeName:f.typeName}}}function sh(n,e){const{world:t,rules:i,playerIndex:s}=n,r=bs(t,s);if(!Wc(e.prerequisites,r))return!1;const o=ss(i,e.typeName);return o===void 0?!1:LE(t,i,s,o)}function LE(n,e,t,i){const s=i===Oe.Building||i===Oe.Defense?"building":i===Oe.Infantry?"infantry":"vehicle";for(const r of rs(n,t)){const o=n.types.nameOf(r.typeId)??"",a=e.buildings.get(o.toUpperCase());if(a!==void 0&&a.factoryKind===s)return!0}return!1}function UE(n,e,t){const i=t.toUpperCase();let s=0;for(const r of rs(n,e))(n.types.nameOf(r.typeId)??"").toUpperCase()===i&&s++;return s}function rh(n,e,t,i){const s=n.game.players[t];if(s===void 0)return 0;const r=NE(n,i);if(r===void 0)return 0;let o=0;for(const a of s.production)for(const c of a.items)c.typeId===r&&o++;return o}function NE(n,e){const t=e.toUpperCase();for(const s of n.entities.valuesInOrder())if((n.types.nameOf(s.typeId)??"").toUpperCase()===t)return s.typeId;const i=n.types.entries();for(let s=0;s<i.length;s++)if((i[s]??"").toUpperCase()===t)return s}function OE(){return{name:"defender",onTick(n){return FE(n)}}}function FE(n){const{world:e,rules:t,playerIndex:i,difficulty:s}=n,r=mn(e,t,i);if(r.length===0)return[];const o=oh(n,r,s.defenseRadiusCells);if(o.length===0)return[];const a=ah(n);if(a.length===0)return[];const c=new Set,l=[];for(const u of o){let f,d=Number.POSITIVE_INFINITY;for(const m of a){if(c.has(m.id))continue;const g=Bs({x:m.posX,y:m.posY},{x:u.posX,y:u.posY});(g<d||g===d&&(f===void 0||m.id<f.id))&&(f=m,d=g)}if(f===void 0)break;c.add(f.id),l.push({kind:ie.AttackEntity,playerIndex:i,entityId:f.id,targetId:u.id})}return l}function oh(n,e,t){const{world:i,rules:s,playerIndex:r}=n,o=t*oe,a=o*o,c=[];for(const l of i.entities.valuesInOrder()){if(!To(l)||l.owner===r||l.owner<0||gn(i,s,l)!==void 0||!xo(i,r,l.cellX,l.cellY))continue;let u=!1;for(const f of e)if(Bs({x:l.posX,y:l.posY},{x:f.posX,y:f.posY})<=a){u=!0;break}u&&c.push(l)}return c}function ah(n){const{world:e,rules:t,playerIndex:i}=n,s=[];for(const r of th(e,t,i)){const o=eh(e,t,r);o!==void 0&&(o.isHarvester||o.deploysInto!==void 0&&o.deploysInto!==""||(o.primaryWeapon??"")===""&&(o.secondaryWeapon??"")===""||r.combatMode===0&&r.state!==ge.Moving&&s.push(r))}return s}const BE=600;function kE(){let n=null,e=null,t=-1;return{name:"squadManager",plan(){return{composition:n,squad:e}},onTick(s){const r=Math.max(1,s.difficulty.attackCadenceTicks);if(n===null&&e===null&&(n=HE(s)),s.world.tick-t<r)return[];if(t=s.world.tick,e!==null){const a=$E(s,e);return a.dissolved&&(e=null,n=null),a.orders}if(n===null)return[];const o=YE(s,n);return o?(e=o.squad,o.orders):[]}}}function HE(n){const{aiDb:e,rng:t,rules:i,difficulty:s}=n,r=new Set;for(const d of i.units.keys())r.add(d);const{usable:o}=Qx(e,r),a=o.filter(d=>zE(d,i));if(a.length===0)return null;const c=GE(a,e.allTeamTypes(),t);if(c===void 0)return null;const l=Math.max(1,s.squadSizeMulNum),u=Math.max(1,s.squadSizeMulDen),f=new Map;for(const d of c.units){const m=d.typeId.toUpperCase(),g=Math.max(1,Math.ceil(d.count*l/u));f.set(m,(f.get(m)??0)+g)}return f.size>0?f:null}function zE(n,e){if(n.units.length===0)return!1;for(const t of n.units){const i=e.units.get(t.typeId.toUpperCase());if(i===void 0||i.isHarvester||i.deploysInto!==void 0&&i.deploysInto!==""||(i.primaryWeapon??"")===""&&(i.secondaryWeapon??"")==="")return!1}return!0}function GE(n,e,t){if(n.length===0)return;const i=n.map(o=>VE(o,e));let s=0;for(const o of i)s+=o;if(s<=0)return n[t.nextInt(0,n.length)];let r=t.nextInt(0,s);for(let o=0;o<n.length;o++)if(r-=i[o],r<0)return n[o];return n[n.length-1]}function VE(n,e){let t=0;for(const i of e)i.taskForce.toLowerCase()===n.id.toLowerCase()&&i.priority>t&&(t=i.priority);return Math.max(1,t)}const WE=3,XE=4;function YE(n,e){const{world:t,playerIndex:i}=n,s=qE(n),r=new Map;for(const d of s){const m=Ao(t,d).toUpperCase(),g=r.get(m);g?g.push(d):r.set(m,[d])}let o=0;for(const[,d]of nf(e))o+=d;if(o<=0)return null;const a=Math.max(1,Math.ceil(o*WE/XE)),c=[];for(const[d,m]of nf(e)){const g=r.get(d)??[],_=Math.min(m,g.length);for(let h=0;h<_;h++)c.push(g[h])}if(c.length<a)return null;const l=KE(n);if(l===null)return null;c.sort((d,m)=>d.id-m.id);const u=c.map(d=>({kind:ie.AttackMove,playerIndex:i,entityId:d.id,targetX:l.x,targetY:l.y}));let f=0;for(const d of c)f+=d.hp;return{squad:{memberIds:c.map(d=>d.id),launchStrength:f,launchTick:t.tick,targetCell:l,bestDistanceCells:ch(c,l),lastProgressTick:t.tick,retreating:!1,threatSeenTick:-1},orders:u}}function ch(n,e){let t=Number.MAX_SAFE_INTEGER;for(const i of n){const s=Math.abs(i.cellX-e.x),r=Math.abs(i.cellY-e.y),o=s>r?s:r;o<t&&(t=o)}return t}function $E(n,e){const{world:t,rules:i,playerIndex:s,difficulty:r}=n,o=[];let a=0;for(const m of e.memberIds){const g=t.entities.get(m);g!==void 0&&g.owner===s&&g.state!==ge.Dead&&(o.push(g),a+=g.hp)}if(o.length===0)return{orders:[],dissolved:!0};const c=Math.max(1,r.attackCadenceTicks),l=mn(t,i,s),u=l.length>0?oh(n,l,r.defenseRadiusCells):[];if(u.length===0)e.threatSeenTick=-1;else{e.threatSeenTick<0&&(e.threatSeenTick=t.tick);const m=new Set(e.memberIds),g=ah(n).filter(x=>!m.has(x.id)).length,_=QE(t,i,s),p=g+_===0&&u.length>=1,y=t.tick-e.threatSeenTick>=c;if(!e.retreating&&p&&y){const x=to(t,i,s);if(e.retreating=!0,x!==void 0){const b={x:Math.trunc(x.x/256),y:Math.trunc(x.y/256)};return{orders:o.map(C=>({kind:ie.AttackMove,playerIndex:s,entityId:C.id,targetX:b.x,targetY:b.y})),dissolved:!0}}}}const f=Math.trunc(e.launchStrength*r.retreatStrengthPct/100);if(!e.retreating&&a<f){const m=to(t,i,s);if(e.retreating=!0,m!=null){const g={x:Math.trunc(m.x/256),y:Math.trunc(m.y/256)};return{orders:o.map(_=>({kind:ie.AttackMove,playerIndex:s,entityId:_.id,targetX:g.x,targetY:g.y})),dissolved:!1}}}if(e.retreating)return{orders:[],dissolved:!0};const d=ch(o,e.targetCell);return d<e.bestDistanceCells&&(e.bestDistanceCells=d,e.lastProgressTick=t.tick),t.tick-e.lastProgressTick>=BE?{orders:[],dissolved:!0}:{orders:[],dissolved:!1}}function qE(n){const{world:e,rules:t,playerIndex:i}=n,s=[];for(const r of th(e,t,i)){const o=eh(e,t,r);o!==void 0&&(o.isHarvester||o.deploysInto!==void 0&&o.deploysInto!==""||(o.primaryWeapon??"")===""&&(o.secondaryWeapon??"")===""||r.combatMode===0&&r.state!==ge.Moving&&s.push(r))}return s}function KE(n){const{world:e,rules:t,playerIndex:i}=n,s=to(e,t,i),r=s!==void 0?{x:Math.trunc(s.x/256),y:Math.trunc(s.y/256)}:void 0,o=r!==void 0?Fy(e,r):void 0;for(const a of e.players){if(a.index===i)continue;const c=JE(n,a.index);if(c===void 0)continue;const l=gn(e,t,c.e),u=l?.foundation.w??1,f=l?.foundation.h??1,d=o!==void 0?ZE(e,c.e.cellX,c.e.cellY,u,f,o):void 0;if(d!==void 0)return d;const m=is(e,c.e.cellX,c.e.cellY,u,f);return m!==void 0?m:{x:c.e.cellX,y:c.e.cellY}}return null}const jE=6;function ZE(n,e,t,i,s,r){const o=e+i-1,a=t+s-1,c=n.width;for(let l=1;l<=jE;l++){const u=e-l,f=t-l,d=o+l,m=a+l;for(let g=f;g<=m;g++)for(let _=u;_<=d;_++)if(!(_>=u+1&&_<=d-1&&g>=f+1&&g<=m-1)&&!(!n.inBounds(_,g)||!n.isPassable(_,g))&&r[g*c+_]===1)return{x:_,y:g}}}function JE(n,e){const{world:t,rules:i,playerIndex:s}=n,r=to(t,i,s);if(r!==void 0){let l,u=Number.POSITIVE_INFINITY;for(const f of mn(t,i,e)){const d=f.posX-r.x,m=f.posY-r.y,g=d*d+m*m;(g<u||g===u&&(l===void 0||f.id<l.id))&&(l=f,u=g)}if(l!==void 0)return{e:l}}const o=wo(t,i,e);if(o!==void 0)return{e:o};const c=mn(t,i,e)[0];return c!==void 0?{e:c}:void 0}function QE(n,e,t){let i=0;for(const s of mn(n,e,t)){const r=gn(n,e,s);r!==void 0&&(r.isConYard||r.isRefinery||r.factoryKind==="none"&&((r.primaryWeapon??"")!==""||(r.secondaryWeapon??"")!=="")&&i++)}return i}function nf(n){return[...n.entries()].sort((e,t)=>e[0]<t[0]?-1:e[0]>t[0]?1:0)}function eb(){return{name:"scout",onTick(){return[]}}}function tb(n){const{playerIndex:e,seed:t,rules:i,aiDb:s}=n,r=nb(n.aiProfile),o=ld(t,e),a=kE(),c=[_E(),IE(a),a,OE(),eb()];return{playerIndex:e,onTick(l){if(Zd(l,e))return[];const u={world:l,playerIndex:e,rng:o,rules:i,aiDb:s,difficulty:r},f=[];for(const d of c)f.push(...d.onTick(u));return zM(f)}}}function nb(n){return n===void 0?nh:typeof n=="string"?pE(n):n}const ib=new TextDecoder;let lh,Kc;const ti=()=>!!Kc,vs=new Map;async function sb(){const n=await fetch("./field.bin");if(!n.ok)throw Error("资源加载失败，请刷新重试");if(!window.DecompressionStream)throw Error("请使用新版 Safari 或 Chrome 打开");const e=new Uint8Array(await new Response(n.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()),t=e.indexOf(10);Kc=JSON.parse(ib.decode(e.subarray(0,t))),lh=e.subarray(t+1)}function uh(n){const e=Kc[n];if(!e)throw Error("缺少数据 "+n);return lh.subarray(e[0],e[0]+e[1])}function rb(n){return Promise.resolve(new Response(uh(n.replace("/assets/","")).slice()))}async function ob(n){const e=uh(n);if(e[0]!==87)return URL.createObjectURL(new Blob([e.slice()],{type:n.startsWith("cameo/")?"image/png":"application/octet-stream"}));const t=e.indexOf(10)+1,i=await createImageBitmap(new Blob([e.slice(t)],{type:"image/webp"})),s=document.createElement("canvas");s.width=i.width,s.height=i.height;const r=s.getContext("2d");r.drawImage(i,0,0),i.close();const o=r.getImageData(0,0,s.width,s.height).data;return s.width=s.height=1,URL.createObjectURL(new Blob([e.slice(1,t),o]))}function zs(n){return vs.has(n)||vs.set(n,ob(n)),vs.get(n)}function ab(){for(const[n,e]of vs)n.startsWith("cameo/")||(e.then(t=>URL.revokeObjectURL(t)),vs.delete(n))}const Co=n=>ti()?rb(n):fetch(n);function cb(n){const e=t=>new Map(Object.entries(t));return{general:n.general,buildings:e(n.buildings),units:e(n.units),weapons:e(n.weapons),warheads:e(n.warheads),projectiles:e(n.projectiles)}}async function lb(){const n=await Co("/assets/rules");if(!n.ok)throw new Error(`rules fetch failed (${n.status}): ${await n.text().catch(()=>n.statusText)}`);return cb(await n.json())}async function ub(){const n=await Co("/assets/audio/manifest");if(!n.ok)throw new Error(`audio manifest fetch failed (${n.status}): ${await n.text().catch(()=>n.statusText)}`);return await n.json()}async function fb(){const n=await Co("/assets/ai");if(!n.ok)throw new Error(`ai fetch failed (${n.status}): ${await n.text().catch(()=>n.statusText)}`);const{aimd:e}=await n.json();return Nc.build(Zx(e))}const ma=0,db=1;function hb(n,e,t){const i=Uint8Array.from(n),s=(r,o)=>r>=0&&o>=0&&r<e&&o<t&&n[o*e+r]===ma;for(let r=0;r<t;r++)for(let o=0;o<e;o++){if(n[r*e+o]===ma)continue;let a=0;s(o-1,r)&&a++,s(o+1,r)&&a++,s(o,r-1)&&a++,s(o,r+1)&&a++,a>=2&&(i[r*e+o]=ma)}return i}function pb(n,e,t,i){for(const s of i)s.x>=0&&s.y>=0&&s.x<e&&s.y<t&&(n[s.y*e+s.x]=db);return n}async function mb(n){const e=await Co(`/assets/map/${encodeURIComponent(n)}`);if(!e.ok)throw new Error(`map '${n}' fetch failed (${e.status}): ${await e.text().catch(()=>e.statusText)}`);const t=await e.json(),i=t.terrain??[],s=pb(hb(Uint8Array.from(t.cells),t.width,t.height),t.width,t.height,i);return{sim:{width:t.width,height:t.height,cells:s},oreByCell:Uint16Array.from(t.oreByCell),width:t.width,height:t.height,theater:t.theater,tileNum:Uint16Array.from(t.tileNum),subTile:Uint8Array.from(t.subTile),heightLevel:Uint8Array.from(t.heightLevel),waypoints:t.startWaypoints,terrainObjects:i}}const gb=["Dustbowl","Arena"];function sf(n,e=gb,t=e[0]??"Dustbowl"){return e.includes(n??"")?n:t}const vr=[{dark:[90,0,0],light:[255,64,64]},{dark:[0,24,96],light:[80,140,255]},{dark:[0,72,0],light:[72,220,72]},{dark:[96,72,0],light:[255,216,64]}];function fh(n){const e=(n%vr.length+vr.length)%vr.length;return vr[e]}function _b(){return new URLSearchParams(globalThis.location?.search??"").get("assets")==="free"||xs!==void 0}async function vb(n,e){if(ti())return Wn(await zs("sprite/techno/"+n));if(_b())try{return await Wn(`/assets/sprite/hd/${n}`)}catch{}try{return await Wn(`/assets/sprite/techno/${n}?theater=${encodeURIComponent(e)}`)}catch(t){console.warn(`sprite for ${n} unavailable: ${t.message}`);return}}async function xb(n,e){if(!ti())try{return await Wn(`/assets/sprite/buildup/${n}?theater=${encodeURIComponent(e)}`)}catch{return}}async function yb(n,e){if(!ti())try{return await Wn(`/assets/sprite/anim/${n}?which=a&theater=${encodeURIComponent(e)}`)}catch{return}}async function Sb(n,e){if(ti())return Wn(await zs("terrainobj/"+n));try{return await Wn(`/assets/terrainobj/${encodeURIComponent(n)}?theater=${encodeURIComponent(e)}`)}catch{return}}async function Mb(n){const e=[...new Set(n.terrainObjects.map(o=>o.type.toUpperCase()))],t=await Promise.all(e.map(async o=>[o,await Sb(o,n.theater)])),i=new Map;for(const[o,a]of t)a&&i.set(o,a);const s=e.filter(o=>!i.has(o));s.length>0&&console.info(`[terrain] ${s.length}/${e.length} terrain-object types have no art this theater: ${s.join(", ")}`);const r=[];for(const o of n.terrainObjects){const a=i.get(o.type.toUpperCase());if(!a)continue;const c=o.y*n.width+o.x,l=n.heightLevel[c]??0;r.push({atlas:a,cellX:o.x,cellY:o.y,heightLevel:l})}return r}const Eb=[{key:"flash",name:"flash",msPerFrame:35},{key:"impactSmall",name:"impactSmall",msPerFrame:45},{key:"impactLarge",name:"impactLarge",msPerFrame:50},{key:"explosionBig",name:"explosionBig",msPerFrame:55}];function bb(n){return n.shadowFrameBase??n.frameCount}async function Tb(){const n=await Promise.all(Eb.map(async i=>{try{const s=await Wn(ti()?await zs("sprite/effect/"+i.name):`/assets/sprite/effect/${i.name}`),r={atlas:s,frameCount:bb(s),msPerFrame:i.msPerFrame};return[i.key,r]}catch(s){return console.info(`[vfx] effect '${i.name}' unavailable: ${s.message}`),[i.key,void 0]}})),e={};for(const[i,s]of n)s&&(e[i]=s);const t=Object.keys(e);return console.info(`[vfx] effect art present: ${t.length>0?t.join(", "):"(none)"}`),e}const Ab=4,wb="/chrome/damage.png";async function Cb(){try{const n=await fetch(ti()?"./damage.png":wb);if(!n.ok)return;const e=await n.blob(),t=await createImageBitmap(e),i=document.createElement("canvas");i.width=t.width,i.height=t.height;const s=i.getContext("2d");if(!s)return;s.drawImage(t,0,0);const r=s.getImageData(0,0,t.width,t.height);return{atlas:{name:"decal:damage",frameCount:1,spriteWidth:t.width,spriteHeight:t.height,color:{format:"rgba",width:t.width,height:t.height,bytes:new Uint8Array(r.data.buffer.slice(0))},frames:[{x:0,y:0,w:t.width,h:t.height,offsetX:0,offsetY:0}]},markCount:Ab}}catch(n){console.info(`[decal] damage decal sheet unavailable: ${n.message}`);return}}async function Rb(n,e){const t=await Dh(ti()?await zs("terrain/"+e.theater):`/assets/terrain/${encodeURIComponent(e.theater)}?map=${encodeURIComponent(rf())}`),i=t.stats;if(i){const y=i.totalCells-i.clearCells,x=y>0?100*i.resolvedCells/y:100,b=`terrain '${rf()}' (${t.theater}): ${i.resolvedCells}/${y} ground cells resolved (${x.toFixed(2)}%), ${i.missCells} missed, ${i.packedTiles} tiles packed`;i.missCells>0||x<99?console.warn(`[terrain] ${b}`):console.info(`[terrain] ${b}`)}const s=[...n.buildings.keys()],r=[...n.units.keys()],o=await Promise.all([...s,...r].map(async y=>[y,await vb(y,e.theater)])),a=new Map;for(const[y,x]of o)x&&a.set(y,x);const c=await Promise.all(s.map(async y=>[y,await xb(y,e.theater)])),l=new Map;for(const[y,x]of c)x&&l.set(y,x);l.size>0&&console.info(`[anim] buildup art present for ${l.size}/${s.length} building types`);const u=await Promise.all(s.map(async y=>[y,await yb(y,e.theater)])),f=new Map;for(const[y,x]of u)x&&f.set(y,x);f.size>0&&console.info(`[anim] idle anim art present for ${f.size}/${s.length} building types`);const d=y=>{const x=y.toUpperCase(),b=a.get(x);if(!b)return;const C=n.buildings.get(x);if(C){const T=l.get(x),R=f.get(x);return{atlas:b,isBuilding:!0,foundation:{w:C.foundation.w,h:C.foundation.h},maxHp:C.strength,...T?{buildup:{atlas:T,ticksPerFrame:1}}:{},...R?{idleAnim:{atlas:R,ticksPerFrame:4}}:{}}}const w=n.units.get(x);if(w){const T=b.frameCount===ba.facings?ba:void 0;return{atlas:b,isBuilding:!1,maxHp:w.strength,...T?{facingLayout:T}:{},...w.isHarvester?{isHarvester:!0,harvesterCapacity:w.harvesterCapacity??0}:{}}}},m={width:e.width,height:e.height,cells:e.sim.cells,tileNum:e.tileNum,subTile:e.subTile,heightLevel:e.heightLevel,oreByCell:e.oreByCell},g=await Mb(e);e.terrainObjects.length>0&&console.info(`[terrain] placed ${g.length}/${e.terrainObjects.length} terrain objects`);const[_,h]=await Promise.all([Tb(),Cb()]);return{renderAssets:{terrain:t,typeInfo:d,houseColor:fh,map:m,props:g,effects:_,...h?{damageDecals:h}:{}},terrain:t}}let xs;function Ib(n,e){xs={stems:n,default:e}}function rf(){const e=new URLSearchParams(globalThis.location?.search??"").get("map"),t=xs?sf(e,xs.stems,xs.default):sf(e);return e!==null&&e!==t&&console.warn(`[map] unknown map '${e}' in ?map=; falling back to '${t}'`),t}const dh=2,Pb=1e4,of="SMCV";function hh(n,e,t){const{width:i,height:s,sim:r}=n,o=(a,c)=>a>=0&&c>=0&&a<i&&c<s&&r.cells[c*i+a]===In.Clear;if(o(e,t))return{x:e,y:t};for(let a=1;a<24;a++)for(let c=-a;c<=a;c++)for(let l=-a;l<=a;l++)if(Math.max(Math.abs(l),Math.abs(c))===a&&o(e+l,t+c))return{x:e+l,y:t+c};return{x:e,y:t}}function Db(n,e,t,i,s){const{width:r,height:o,sim:a}=n;for(let c=0;c<s;c++)for(let l=0;l<i;l++){const u=e+l,f=t+c;if(u<0||f<0||u>=r||f>=o||a.cells[f*r+u]!==In.Clear)return!1}return!0}function Lb(n,e,t,i,s){const r=(o,a)=>{const c=vd(o,a,i,s);return Db(n,c.x,c.y,i,s)};if(r(e,t))return{x:e,y:t};for(let o=1;o<40;o++)for(let a=-o;a<=o;a++)for(let c=-o;c<=o;c++)if(Math.max(Math.abs(c),Math.abs(a))===o&&r(e+c,t+a))return{x:e+c,y:t+a};return hh(n,e,t)}function Ub(n,e){const t=o=>{const a=n.waypoints.find(u=>u.number===o);if(a)return{x:a.x,y:a.y};const c=o===0?n.width*.33:n.width*.66,l=o===0?n.height*.66:n.height*.33;return{x:Math.round(c),y:Math.round(l)}},i=e.units.get("SMCV")?.deploysInto,s=i?e.buildings.get(i)?.foundation:void 0,r=[];for(let o=0;o<dh;o++){const a=t(o),c=s?Lb(n,a.x,a.y,s.w,s.h):hh(n,a.x,a.y);r.push({player:o,cellX:c.x,cellY:c.y})}return r}function Nb(n,e){const t=hy({map:n.sim,seed:20816,playerCount:dh,startingCredits:Pb,rules:e,oreByCell:n.oreByCell}),i=Ub(n,e),s=e.units.get(of)?.strength??1e3,r=i.map(o=>({kind:ie.SpawnEntity,playerIndex:o.player,typeName:of,cellX:o.cellX,cellY:o.cellY,facing:o.player===0?0:32768,hp:s}));return Qd(t,ph(r)),{world:t,spawns:i}}function ph(n){const e=new Map,t=[];for(const i of n){const s=e.get(i.playerIndex)??0;e.set(i.playerIndex,s+1),t.push({...i,orderIndex:s})}return t}function Ob(n){return{*entitiesInOrder(){for(const e of n.entities.valuesInOrder())yield e},typeName(e){return n.types.nameOf(e)},tick(){return n.tick},harvesterCargo(e){return n.game.global.harvesters.get(e)?.cargo},oreGrid(){return n.game.global.oreByCell}}}function Fb(n,e){const t=n>0?n|0:0,i=e>0?e|0:0,s=t+i;return s<=0?0:i>0?Math.max(0,Math.min(99,Math.floor(t/s*100))):100}Oe.Building,Oe.Defense,Oe.Infantry,Oe.Vehicle;const Bb=new Set(["ConstructionComplete","ProductionComplete","ProductionPaused","UnitReady","UnitKilled","BuildingDestroyed","UnitPromoted","LowPower","PowerRestored","SilosNeeded"]);function mh(n){const e=/^p(\d+)(?:\s|$)/.exec(n);return e?Number.parseInt(e[1],10):-1}function af(n){return n.kind.startsWith("reject:")}const kb=new Set(["UnitKilled","BuildingDestroyed"]);function Hb(n){const e=/entity (\d+)/.exec(n);return e?Number.parseInt(e[1],10):-1}function gh(n){const e=/#(\d+)/.exec(n);return e?Number.parseInt(e[1],10):-1}function zb(n,e,t){if(n.kind==="CreditsChanged"||!af(n)&&!Bb.has(n.kind)||t!==void 0&&kb.has(n.kind)&&!t.has(gh(n.detail)))return!1;if(t!==void 0&&af(n)){const s=Hb(n.detail);if(s>=0&&!t.has(s))return!1}const i=mh(n.detail);return!(i>=0&&i!==e)}function Gb(n,e,t,i){const s=[];for(const r of n)zb(r,e,i)&&s.push(r);return s.slice(-5)}function _h(n){const e=n.eventsDropped;return typeof e=="number"&&e>0?e:0}function vh(n,e,t){const i=n-t;return i<0?0:i>e?e:i}const Be=0,xr=28,cf=208,Vb=720,Wb=Math.SQRT1_2,Xb=50,Yb=40,$b=40,lf=-1;class qb{constructor(e,t,i,s=void 0){this.world=e,this.renderer=t,this.canvas=i,this.fogGate=s,this.install()}world;renderer;canvas;fogGate;selected=new Set;inspected=void 0;pending=[];attackMoveArmed=!1;placement=null;panKeys={up:!1,down:!1,left:!1,right:!1};mouseX=0;mouseY=0;dragStart=null;dragging=!1;groups=Array.from({length:10},()=>[]);groupLastTap=Array.from({length:10},()=>0);bookmarks=Array.from({length:9},()=>null);lastEventCell=null;eventScanIdx=0;everLocalIds=new Set;helpOpen=!1;matchOverVisible;onFocusTab=void 0;lastCameraMs=null;takePendingOrders(){if(this.pruneDeadSelection(),this.pending.length===0)return[];const e=ph(this.pending);return this.pending=[],e}pruneDeadSelection(){for(const e of this.selected)this.world.entities.get(e)===void 0&&this.selected.delete(e)}push(e){this.pending.push(e)}pointerCell(){return this.renderer.pickCell(this.mouseX,this.mouseY)}get bandBox(){return this.mouseX<0||this.mouseY<0?null:Kb(this.dragStart,{x:this.mouseX,y:this.mouseY},this.dragging)}cursorMode(){if(this.mouseY<$b)return"default";const e=this.selected.size>0;let t=!1,i=!1,s=!1,r=!1,o=!1;if(e&&!this.placement){const a=this.renderer.pickEntity(this.worldView(),this.mouseX,this.mouseY),c=a!==void 0?this.world.entities.get(a):void 0;t=!!c&&c.owner!==Be&&c.state!==2&&this.selectionHasArmedUnit();const l=this.selectionHasHarvester();l&&c&&c.owner===Be&&c.state!==2&&this.isRefineryEntity(c)&&(s=!0),c&&this.selected.has(c.id)&&this.isDeployableEntity(c)&&(r=!0);const u=this.pointerCell();l&&!s&&this.oreExplored(u.x,u.y)&&(i=!0),!this.world.isPassable(u.x,u.y)&&(this.fogGate===void 0||this.fogGate.isCellExplored(u.x,u.y))&&(o=!0)}return jb({placing:this.placement!==null,attackArmed:this.attackMoveArmed,hostileUnderCursor:t,hasSelection:e,harvestUnderCursor:i,refineryUnderCursor:s,deployUnderCursor:r,impassableUnderCursor:o})}selectionHasHarvester(){for(const e of this.selected){const t=this.world.entities.get(e);if(t&&this.isHarvesterEntity(t))return!0}return!1}isHarvesterEntity(e){return Ye(this.world.rules,this.typeNameOf(e.typeId)??"")?.isHarvester===!0}isRefineryEntity(e){return st(this.world.rules,this.typeNameOf(e.typeId)??"")?.isRefinery===!0}isArmedEntity(e){const t=Ye(this.world.rules,this.typeNameOf(e.typeId)??"");return t?t.primaryWeapon!==""||t.secondaryWeapon!=="":!1}selectionHasArmedUnit(){for(const e of this.selected){const t=this.world.entities.get(e);if(t&&!this.isBuildingEntity(t)&&this.isArmedEntity(t))return!0}return!1}isBuildingEntity(e){return st(this.world.rules,this.typeNameOf(e.typeId)??"")!==void 0}isDeployableEntity(e){const t=Ye(this.world.rules,this.typeNameOf(e.typeId)??"");return t?.deploysInto!==void 0&&t.deploysInto!==""}oreAt(e,t){return e<0||t<0||e>=this.world.width||t>=this.world.height?0:this.world.game.global.oreByCell[t*this.world.width+e]??0}oreExplored(e,t){return this.oreAt(e,t)<=0?!1:this.fogGate===void 0?!0:this.fogGate.isCellExplored(e,t)}updateCamera(){this.pruneDeadSelection(),this.scanEventLocation();const e=this.nowMs(),t=this.lastCameraMs;if(this.lastCameraMs=e,t===null)return;const i=Math.min(Xb,Math.max(0,e-t));let s=0,r=0;this.panKeys.left&&(s-=1),this.panKeys.right&&(s+=1),this.panKeys.up&&(r-=1),this.panKeys.down&&(r+=1);const o=this.canvas.clientWidth,a=this.canvas.clientHeight,c=this.mobileInput?{dx:0,dy:0}:eT(this.mouseX,this.mouseY,o,a);s+=c.dx,r+=c.dy;const l=nT(s,r,i);if(l.dx!==0||l.dy!==0){const u=this.renderer.panBy(l.dx,l.dy);this.dragStart&&(this.dragStart=tT(this.dragStart,u.dx,u.dy))}}updatePlacement(){if(!this.placement||this.mouseX<0||this.mouseY<0)return;const e=this.mobileInput?{x:this.placement.cellX,y:this.placement.cellY}:this.pointerCell();this.placement.cellX=e.x,this.placement.cellY=e.y;const t=Vi(this.world,Be,this.placement.typeName,e.x,e.y);this.placement.ok=t.ok}beginPlacement(e){const t=st(this.world.rules,e);t&&(this.attackMoveArmed=!1,this.placement={typeName:e.toUpperCase(),cellX:0,cellY:0,ok:!1,w:t.foundation.w,h:t.foundation.h})}cancelPlacement(){this.placement=null,this.attackMoveArmed=!1}startProduction(e){this.push({kind:ie.StartProduction,playerIndex:Be,typeName:e})}setCredits(e){this.push({kind:ie.SetCredits,playerIndex:Be,credits:e})}cancelProduction(e,t){const i=this.world.game.players[Be]?.production[e];if(!i)return;const s=iT(i.items,r=>this.world.types.nameOf(r),t);s>=0&&this.push({kind:ie.CancelProduction,playerIndex:Be,queueKind:e,itemIndex:s})}mobileInput=!1;boxArmed=!1;get advancing(){return this.attackMoveArmed}armAdvance(){this.boxArmed=!1,this.attackMoveArmed=!this.attackMoveArmed}selectArmy(){this.inspected=void 0,this.selected.clear();for(const e of this.world.entities.valuesInOrder())e.owner===0&&e.state!==2&&!this.isBuildingEntity(e)&&!this.isHarvesterEntity(e)&&this.isArmedEntity(e)&&this.selected.add(e.id)}halt(){for(const e of this.selected)this.push({kind:ie.Stop,playerIndex:0,entityId:e});this.attackMoveArmed=!1}confirm(){if(!this.placement)return;const{cellX:e,cellY:t,typeName:i}=this.placement;Vi(this.world,0,i,e,t).ok&&(this.push({kind:ie.PlaceBuilding,playerIndex:0,typeName:i,cellX:e,cellY:t}),this.cancelPlacement())}preview(e){this.boxArmed=!1,this.beginPlacement(e);const t=this.placement;if(!t)return;this.mobileInput=!0,this.mouseX=this.canvas.clientWidth*.5,this.mouseY=this.canvas.clientHeight*.5;const i=this.pointerCell();let s=1/0;for(const o of this.world.entities.valuesInOrder())if(!(o.owner!==0||!this.isBuildingEntity(o)))for(let a=o.cellY-7;a<=o.cellY+7;a++)for(let c=o.cellX-7;c<=o.cellX+7;c++){let l=(i.x-c-t.w/2)**2+(i.y-a-t.h/2)**2;if(l>=s)continue;for(const f of this.world.entities.valuesInOrder()){if(f.owner!==0||!this.isBuildingEntity(f))continue;const d=st(this.world.rules,this.typeNameOf(f.typeId)).foundation,m=Math.max(0,c-f.cellX-d.w,f.cellX-c-t.w),g=Math.max(0,a-f.cellY-d.h,f.cellY-a-t.h),_=Math.max(m,g);l+=_===0?55:_===1?12:0,Math.abs(c-a-f.cellX+f.cellY)<t.w+d.w-1&&Math.abs(c+a-f.cellX-f.cellY)<8&&(l+=24)}for(let f=0;f<t.h;f++)for(let d=0;d<t.w;d++)this.oreAt(c+d,a+f)>0&&(l+=80);const u=this.renderer.cellToClient(c+t.w/2,a+t.h/2);(u.px<45||u.py<80||u.px>innerWidth-45||u.py>innerHeight-95)&&(l+=32),!(l>=s||!Vi(this.world,0,e,c,a).ok)&&(s=l,t.cellX=c,t.cellY=a,t.ok=!0)}Number.isFinite(s)||(t.cellX=i.x,t.cellY=i.y);const r=this.renderer.cellToClient(t.cellX+t.w/2,t.cellY+t.h/2);(r.px<55||r.py<106||r.px>innerWidth-55||r.py>innerHeight-108)&&this.renderer.centerOnCell(t.cellX,t.cellY)}touchTap(e,t){if(this.mouseX=e,this.mouseY=t,this.boxArmed=!1,this.placement){const r=this.pointerCell(),o=this.placement;o.cellX=r.x-Math.floor(o.w/2),o.cellY=r.y-Math.floor(o.h/2),this.updatePlacement();return}if(this.attackMoveArmed){this.issueAttackMove(e,t),this.attackMoveArmed=!1;return}let i=this.renderer.pickEntity(this.worldView(),e,t);if(i===void 0)for(const[r,o]of[[0,8],[0,-8],[9,0],[-9,0],[0,14]]){const a=this.renderer.pickEntity(this.worldView(),e+r,t+o);if(a!==void 0){i=a,e+=r,t+=o;break}}const s=i!==void 0?this.world.entities.get(i):void 0;s?.owner===0&&!(this.isRefineryEntity(s)&&this.selectionHasHarvester())?this.leftClickOrDouble(e,t):this.selected.size>0?this.onRightClick(e,t):this.leftClickSelect(e,t)}enableTouch(){const e=this.canvas,t=new Map;let i=!1,s=!1,r={x:0,y:0};const o=()=>{t.clear(),i=!1,s=!1,this.dragging=!1,this.dragStart=null};window.addEventListener("resize",o),window.addEventListener("blur",o),e.addEventListener("pointerdown",a=>{if(a.pointerType==="mouse")return;a.preventDefault(),this.mobileInput=!0,e.setPointerCapture(a.pointerId);const c=this.localPos(a);if(t.set(a.pointerId,c),t.size!==1||i){i=!0,this.dragStart=null;return}r=c,s=!1,this.boxArmed&&(this.dragStart=r)}),e.addEventListener("pointermove",a=>{const c=t.get(a.pointerId);if(!c)return;a.preventDefault();const l=this.localPos(a);if(t.set(a.pointerId,l),i){if(t.size!==2)return;const f=[...t.entries()].find(([g])=>g!==a.pointerId)[1],d=Math.hypot(c.x-f.x,c.y-f.y),m=Math.hypot(l.x-f.x,l.y-f.y);this.renderer.panBy((c.x-l.x)/2,(c.y-l.y)/2),d>14&&m>14&&this.renderer.zoomStep(this.renderer.zoomLevel()*(m/d-1),(l.x+f.x)/2,(l.y+f.y)/2,!0);return}if(!s&&Math.hypot(l.x-r.x,l.y-r.y)<7)return;const u=s?c:r;s=!0,this.boxArmed?(this.dragging=!0,this.mouseX=l.x,this.mouseY=l.y):this.renderer.panBy(u.x-l.x,u.y-l.y)}),e.addEventListener("pointerup",a=>{if(!t.delete(a.pointerId))return;const c=this.localPos(a);i||(s&&this.boxArmed?(this.bandSelect(r,c),this.boxArmed=!1):s||this.touchTap(c.x,c.y)),t.size||o()}),e.addEventListener("pointercancel",o),e.addEventListener("lostpointercapture",a=>{t.has(a.pointerId)&&o()})}install(){const e=this.canvas;e.addEventListener("mousemove",t=>this.onMouseMove(t)),e.addEventListener("mousedown",t=>this.onMouseDown(t)),window.addEventListener("mouseup",t=>this.onMouseUp(t)),e.addEventListener("contextmenu",t=>t.preventDefault()),e.addEventListener("wheel",t=>this.onWheel(t),{passive:!1}),e.addEventListener("mouseleave",()=>this.neutralizePointer()),window.addEventListener("blur",()=>this.onFocusLost()),window.addEventListener("keydown",t=>this.onKeyDown(t)),window.addEventListener("keyup",t=>this.onKeyUp(t))}neutralizePointer(){this.mouseX=lf,this.mouseY=lf}onFocusLost(){this.neutralizePointer(),this.panKeys.up=this.panKeys.down=this.panKeys.left=this.panKeys.right=!1,this.dragStart=null,this.dragging=!1}localPos(e){const t=this.canvas.getBoundingClientRect();return{x:e.clientX-t.left,y:e.clientY-t.top}}onMouseMove(e){this.mobileInput=!1;const t=this.localPos(e);if(this.mouseX=t.x,this.mouseY=t.y,this.dragStart){const i=t.x-this.dragStart.x,s=t.y-this.dragStart.y;i*i+s*s>36&&(this.dragging=!0)}}onMouseDown(e){const t=this.localPos(e);if(e.button===0){if(this.placement){this.mobileInput=!1,this.mouseX=t.x,this.mouseY=t.y,this.commitPlacement();return}this.dragStart={x:t.x,y:t.y},this.dragging=!1}else if(e.button===2){if(this.placement){this.cancelPlacement();return}if(this.attackMoveArmed){this.attackMoveArmed=!1;return}this.onRightClick(t.x,t.y)}}onMouseUp(e){if(e.button!==0||!this.dragStart)return;const t=this.localPos(e);this.dragging?this.bandSelect(this.dragStart,t):this.attackMoveArmed?this.issueAttackMove(t.x,t.y):this.leftClickOrDouble(t.x,t.y),this.attackMoveArmed=!1,this.dragStart=null,this.dragging=!1}lastClickMs=0;lastClickType=void 0;leftClickOrDouble(e,t){const i=this.renderer.pickEntity(this.worldView(),e,t),s=i!==void 0?this.world.entities.get(i):void 0,r=this.nowMs();if(s&&this.selected.has(s.id)&&this.isDeployableEntity(s)){this.push({kind:ie.DeployEntity,playerIndex:Be,entityId:s.id}),this.lastClickMs=0,this.lastClickType=void 0;return}if(this.isOwnUnit(s)&&this.lastClickType===s.typeId&&r-this.lastClickMs<=xh){this.selectSameTypeOnScreen(s.typeId),this.lastClickMs=0,this.lastClickType=void 0;return}this.leftClickSelect(e,t),this.lastClickMs=r,this.lastClickType=this.isOwnUnit(s)?s.typeId:void 0}leftClickSelect(e,t){const i=this.renderer.pickEntity(this.worldView(),e,t);if(this.selected.clear(),this.inspected=void 0,i!==void 0){const s=this.world.entities.get(i);if(!s||s.state===2)return;s.owner===Be?this.selected.add(i):this.inspected=i}}renderSelection(){if(this.inspected===void 0)return this.selected;if(this.world.entities.get(this.inspected)===void 0)return this.inspected=void 0,this.selected;const e=new Set(this.selected);return e.add(this.inspected),e}bandSelect(e,t){const i=Math.min(e.x,t.x),s=Math.max(e.x,t.x),r=Math.min(e.y,t.y),o=Math.max(e.y,t.y);this.selected.clear(),this.inspected=void 0;for(const a of this.world.entities.valuesInOrder()){if(a.owner!==Be||a.state===2||st(this.world.rules,this.typeNameOf(a.typeId)??""))continue;const c=this.renderer.cellToClient(a.posX/oe,a.posY/oe);c.px>=i&&c.px<=s&&c.py>=r&&c.py<=o&&this.selected.add(a.id)}}onRightClick(e,t){if(this.selected.size===0){this.inspected=void 0;return}const i=this.renderer.pickEntity(this.worldView(),e,t);if(i!==void 0){const u=this.world.entities.get(i);if(u&&u.owner!==Be&&u.state!==2){for(const f of this.selected){const d=this.world.entities.get(f);if(!(d&&this.isBuildingEntity(d))){if(d&&!this.isArmedEntity(d)){const m=u.cellX*oe+(oe>>1),g=u.cellY*oe+(oe>>1);this.push({kind:ie.MoveEntity,playerIndex:Be,entityId:f,targetX:m,targetY:g});continue}this.push({kind:ie.AttackEntity,playerIndex:Be,entityId:f,targetId:i})}}return}if(u&&u.owner===Be&&u.state!==2&&this.isRefineryEntity(u)){const f=[],d=[];for(const m of this.selected){const g=this.world.entities.get(m);g&&(this.isHarvesterEntity(g)?f:d).push(m)}if(f.length>0){for(const m of f)this.push({kind:ie.Harvest,playerIndex:Be,entityId:m,cellX:u.cellX,cellY:u.cellY,refineryId:i});d.length>0&&this.spreadMove(u.cellX,u.cellY,d);return}}}const s=this.renderer.pickCell(e,t),r=this.world.isPassable(s.x,s.y),o=this.oreExplored(s.x,s.y),a=s.x*oe+(oe>>1),c=s.y*oe+(oe>>1),l=[];for(const u of this.selected){const f=this.world.entities.get(u);if(!f)continue;if(o&&this.isHarvesterEntity(f)){this.push({kind:ie.Harvest,playerIndex:Be,entityId:u,cellX:s.x,cellY:s.y});continue}const d=this.factoryQueueKind(f);if(d!==void 0){this.push({kind:ie.SetRallyPoint,playerIndex:Be,queueKind:d,leptonX:a,leptonY:c});continue}this.isBuildingEntity(f)||l.push(u)}r&&l.length>0&&this.spreadMove(s.x,s.y,l)}factoryQueueKind(e){const t=this.typeNameOf(e.typeId),i=t?st(this.world.rules,t):void 0;return i?yh(i.factoryKind):void 0}issueAttackMove(e,t){const i=this.renderer.pickEntity(this.worldView(),e,t);if(i!==void 0){const r=this.world.entities.get(i);if(r&&r.owner!==Be&&r.state!==2){for(const o of this.selected){const a=this.world.entities.get(o);if(!(a&&this.isBuildingEntity(a))){if(a&&!this.isArmedEntity(a)){const c=r.cellX*oe+(oe>>1),l=r.cellY*oe+(oe>>1);this.push({kind:ie.MoveEntity,playerIndex:Be,entityId:o,targetX:c,targetY:l});continue}this.push({kind:ie.AttackEntity,playerIndex:Be,entityId:o,targetId:i})}}return}}const s=this.renderer.pickCell(e,t);for(const r of this.selected){const o=this.world.entities.get(r);o&&this.isBuildingEntity(o)||this.push({kind:ie.AttackMove,playerIndex:Be,entityId:r,targetX:s.x,targetY:s.y})}}spreadMove(e,t,i=this.selected){const s=i===this.selected?[...this.selected]:[...i],r=sT(s.length);let o=0;for(const a of s){const c=r[o++]??{dx:0,dy:0},l=(e+c.dx)*oe+(oe>>1),u=(t+c.dy)*oe+(oe>>1);this.push({kind:ie.MoveEntity,playerIndex:Be,entityId:a,targetX:l,targetY:u})}}deploySelected(){for(const e of this.selected){const t=this.world.entities.get(e);if(!t)continue;const i=this.typeNameOf(t.typeId);if((i?this.world.rules.units.get(i.toUpperCase()):void 0)?.deploysInto){this.push({kind:ie.DeployEntity,playerIndex:Be,entityId:e});return}}}isOwnUnit(e){return!e||e.owner!==Be||e.state===2?!1:!st(this.world.rules,this.typeNameOf(e.typeId)??"")}screenBounds(){const e=this.canvas.clientWidth,t=this.canvas.clientHeight,i=[this.renderer.pickCell(0,0),this.renderer.pickCell(e,0),this.renderer.pickCell(0,t),this.renderer.pickCell(e,t)];return{minX:Math.min(...i.map(s=>s.x)),maxX:Math.max(...i.map(s=>s.x)),minY:Math.min(...i.map(s=>s.y)),maxY:Math.max(...i.map(s=>s.y))}}onScreen(e,t){const i=Math.floor(e.posX/oe),s=Math.floor(e.posY/oe);return i>=t.minX&&i<=t.maxX&&s>=t.minY&&s<=t.maxY}selectSameTypeOnScreen(e){const t=e??this.primaryType();if(t===void 0)return;const i=this.screenBounds();this.selected.clear(),this.inspected=void 0;for(const s of this.world.entities.valuesInOrder())!this.isOwnUnit(s)||s.typeId!==t||this.onScreen(s,i)&&this.selected.add(s.id)}primaryType(){for(const e of this.selected)return this.world.entities.get(e)?.typeId}selectCombatOnScreen(){const e=this.screenBounds();this.selected.clear(),this.inspected=void 0;for(const t of this.world.entities.valuesInOrder()){if(!this.isOwnUnit(t)||!this.onScreen(t,e))continue;const i=Ye(this.world.rules,this.typeNameOf(t.typeId)??"");if(!i||i.isHarvester||i.deploysInto)continue;(i.primaryWeapon!==""||i.secondaryWeapon!=="")&&this.selected.add(t.id)}}assignGroup(e){e<1||e>9||(this.groups[e]=[...this.selected])}selectGroup(e,t=this.nowMs()){if(e<1||e>9)return;const i=uf(this.groups[e],r=>this.isOwnUnit(this.world.entities.get(r)));if(this.groups[e]=i,i.length===0)return;const s=Jb(t,this.groupLastTap[e]||void 0);this.groupLastTap[e]=s.lastTapMs,this.selected.clear(),this.inspected=void 0;for(const r of i)this.selected.add(r);s.center&&this.centerOnSelection()}centerOnSelection(){const e=[];for(const i of this.selected){const s=this.world.entities.get(i);s&&e.push({x:Math.floor(s.posX/oe),y:Math.floor(s.posY/oe)})}const t=Qb(e);t&&this.renderer.centerOnCell(t.x,t.y)}groupChips(){const e=[];for(let t=1;t<=9;t++){const i=uf(this.groups[t],s=>this.isOwnUnit(this.world.entities.get(s)));this.groups[t]=i,i.length>0&&e.push({n:t,count:i.length})}return e}centerOnBase(){let e;for(const t of this.world.entities.valuesInOrder()){if(t.owner!==Be||t.state===2)continue;const i=this.typeNameOf(t.typeId);if(!i)continue;if(st(this.world.rules,i)&&this.isConYard(i)){this.renderer.centerOnCell(t.cellX,t.cellY);return}Ye(this.world.rules,i)?.deploysInto&&(e??=t)}e&&this.renderer.centerOnCell(e.cellX,e.cellY)}isConYard(e){const t=e.toUpperCase();for(const i of this.world.rules.units.values())if(i.deploysInto&&i.deploysInto.toUpperCase()===t)return!0;return!1}setBookmark(e){if(e<5||e>8)return;const t=this.renderer.pickCell(this.canvas.clientWidth/2,this.canvas.clientHeight/2);this.bookmarks[e]={x:t.x,y:t.y}}jumpBookmark(e){if(e<5||e>8)return;const t=this.bookmarks[e];t&&this.renderer.centerOnCell(t.x,t.y)}scanEventLocation(){const e=this.world.events,t=this.world.eventsDropped??0,i=Math.min(Math.max(this.eventScanIdx-t,0),e.length);for(let s=i;s<e.length;s++){const r=mh(e[s].detail);if(r!==-1&&r!==Be)continue;const o=e[s].kind;if((o==="UnitKilled"||o==="BuildingDestroyed")&&!this.everLocalIds.has(gh(e[s].detail)))continue;const a=Lr(e[s].detail);a&&(this.lastEventCell=a)}for(const s of this.world.entities.valuesInOrder())s.owner===Be&&this.everLocalIds.add(s.id);this.eventScanIdx=t+e.length}jumpToLastEvent(){this.lastEventCell&&this.renderer.centerOnCell(this.lastEventCell.x,this.lastEventCell.y)}scatterSelection(){if(this.selected.size===0)return;const e=new Set,t=this.world.width;for(const s of this.world.entities.valuesInOrder())s.state!==2&&e.add(s.cellY*t+s.cellX);const i=(s,r)=>s>=0&&r>=0&&s<this.world.width&&r<this.world.height&&!e.has(r*t+s);for(const s of this.selected){const r=this.world.entities.get(s);if(!r||this.isBuildingEntity(r))continue;const o=Math.floor(r.posX/oe),a=Math.floor(r.posY/oe),c=Zb(o,a,i);e.add(c.y*t+c.x);const l=c.x*oe+(oe>>1),u=c.y*oe+(oe>>1);this.push({kind:ie.MoveEntity,playerIndex:Be,entityId:s,targetX:l,targetY:u})}}nowMs(){return typeof performance<"u"?performance.now():Date.now()}commitPlacement(){const e=this.placement;e&&(this.updatePlacement(),e.ok&&(this.push({kind:ie.PlaceBuilding,playerIndex:Be,typeName:e.typeName,cellX:e.cellX,cellY:e.cellY}),this.placement=null,this.attackMoveArmed=!1))}onWheel(e){e.preventDefault();const t=this.localPos(e);this.renderer.zoomStep(e.deltaY<0?.25:-.25,t.x,t.y)}onKeyDown(e){if(!e.isComposing){if(this.helpOpen){(e.key==="?"||e.key==="Escape")&&(this.helpOpen=!1,e.stopImmediatePropagation()),e.preventDefault();return}if(e.key>="1"&&e.key<="9"){const t=Number.parseInt(e.key,10);e.ctrlKey?this.assignGroup(t):this.selectGroup(t),e.preventDefault();return}if(e.key==="F5"||e.key==="F6"||e.key==="F7"||e.key==="F8"){const t=Number.parseInt(e.key.slice(1),10);e.ctrlKey||e.metaKey?this.setBookmark(t):this.jumpBookmark(t),e.preventDefault();return}if(!((e.ctrlKey||e.metaKey)&&e.key!=="a"&&e.key!=="A"&&!/^[1-9]$/.test(e.key)))switch(e.key){case"ArrowUp":this.panKeys.up=!0,e.preventDefault();break;case"ArrowDown":this.panKeys.down=!0,e.preventDefault();break;case"ArrowLeft":this.panKeys.left=!0,e.preventDefault();break;case"ArrowRight":this.panKeys.right=!0,e.preventDefault();break;case"d":case"D":this.deploySelected();break;case"a":case"A":e.ctrlKey||e.metaKey?(this.selectCombatOnScreen(),e.preventDefault()):this.placement===null&&(this.attackMoveArmed=!0);break;case"s":case"S":for(const t of this.selected)this.push({kind:ie.Stop,playerIndex:Be,entityId:t});break;case"e":case"E":this.selectSameTypeOnScreen();break;case"q":case"Q":this.onFocusTab?.(Oe.Building);break;case"w":case"W":this.onFocusTab?.(Oe.Defense);break;case"r":case"R":this.onFocusTab?.(Oe.Vehicle);break;case"x":case"X":this.scatterSelection();break;case"h":case"H":this.centerOnBase();break;case" ":this.jumpToLastEvent(),e.preventDefault();break;case"?":this.matchOverVisible?.()||(this.helpOpen=!this.helpOpen);break;case"Escape":{const t=this.placement!==null||this.attackMoveArmed||this.helpOpen||this.inspected!==void 0;this.cancelPlacement(),this.attackMoveArmed=!1,this.helpOpen=!1,this.inspected=void 0,t&&e.stopImmediatePropagation();break}default:return}}}onKeyUp(e){switch(e.key){case"ArrowUp":this.panKeys.up=!1;break;case"ArrowDown":this.panKeys.down=!1;break;case"ArrowLeft":this.panKeys.left=!1;break;case"ArrowRight":this.panKeys.right=!1;break;default:return}}typeNameOf(e){return this.world.types.nameOf(e)}worldView(){const e=this.world;return{*entitiesInOrder(){for(const t of e.entities.valuesInOrder())yield t},typeName(t){return e.types.nameOf(t)}}}}function Kb(n,e,t){if(!n||!t)return null;const i=Math.min(n.x,e.x),s=Math.min(n.y,e.y),r=Math.abs(e.x-n.x),o=Math.abs(e.y-n.y);return{x:i,y:s,w:r,h:o}}function jb(n){return n.placing?"placement":n.attackArmed||n.hostileUnderCursor?"attack":n.hasSelection?n.harvestUnderCursor?"harvest":n.refineryUnderCursor?"enter":n.deployUnderCursor?"deploy":n.impassableUnderCursor?"no-entry":"move":"default"}function Zb(n,e,t,i=4){const s=[{dx:1,dy:0},{dx:1,dy:1},{dx:0,dy:1},{dx:-1,dy:1},{dx:-1,dy:0},{dx:-1,dy:-1},{dx:0,dy:-1},{dx:1,dy:-1}];for(let r=1;r<=i;r++)for(const o of s){const a=n+o.dx*r,c=e+o.dy*r;if(t(a,c))return{x:a,y:c}}return{x:n,y:e}}function uf(n,e){const t=[];for(const i of n)e(i)&&t.push(i);return t}function Jb(n,e){return{select:!0,center:e!==void 0&&n-e<=xh,lastTapMs:n}}const xh=400;function Qb(n){if(n.length===0)return null;let e=0,t=0;for(const i of n)e+=i.x,t+=i.y;return{x:Math.floor(e/n.length),y:Math.floor(t/n.length)}}function Lr(n){const e=/@(\d+),(\d+)/.exec(n);if(e)return{x:Number.parseInt(e[1],10),y:Number.parseInt(e[2],10)};const t=/^(\d+),(\d+)(?:\s|$)/.exec(n);return t?{x:Number.parseInt(t[1],10),y:Number.parseInt(t[2],10)}:null}function eT(n,e,t,i){if(n<0||n>t||e<0||e>i)return{dx:0,dy:0};let s=0,r=0;return n<xr?s-=1:n>t-cf-xr&&n<t-cf&&(s+=1),e<xr+Yb?r-=1:e>i-xr&&(r+=1),{dx:s,dy:r}}function tT(n,e,t){return{x:n.x-e,y:n.y-t}}function nT(n,e,t){const i=Math.sign(n),s=Math.sign(e);if(i===0&&s===0)return{dx:0,dy:0};const r=i!==0&&s!==0?Wb:1,o=Vb*t/1e3;return{dx:i*o*r,dy:s*o*r}}function yh(n){if(n==="infantry")return Oe.Infantry;if(n==="vehicle")return Oe.Vehicle}function iT(n,e,t){const i=t.toUpperCase();for(let s=n.length-1;s>=0;s--){const r=e(n[s].typeId);if(r!==void 0&&r.toUpperCase()===i)return s}return-1}function sT(n){const e=[],t=[{dx:0,dy:0},{dx:1,dy:0},{dx:-1,dy:0},{dx:0,dy:1},{dx:0,dy:-1},{dx:1,dy:1},{dx:-1,dy:-1},{dx:1,dy:-1},{dx:-1,dy:1}];let i=0;for(;e.length<n;){if(i<t.length)e.push(t[i]);else{const s=2+Math.floor((i-t.length)/8),r=(i-t.length)%8,o=[{dx:s,dy:0},{dx:-s,dy:0},{dx:0,dy:s},{dx:0,dy:-s},{dx:s,dy:s},{dx:-s,dy:-s},{dx:s,dy:-s},{dx:-s,dy:s}];e.push(o[r])}i++}return e}const Sh=2166136261,ms=16777619;function rT(n,e=Sh){let t=e>>>0;for(let i=0;i<n.length;i++){const s=n[i]>>>0;t=Math.imul(t^s&255,ms)>>>0,t=Math.imul(t^s>>>8&255,ms)>>>0,t=Math.imul(t^s>>>16&255,ms)>>>0,t=Math.imul(t^s>>>24&255,ms)>>>0}return t>>>0}function oT(n){const e=Math.imul(Sh^n.length&65535,ms)>>>0;return rT(n,e)}function aT(n,e,t){const i=t!=="off";let s=-1,r=0,o=0;const a=()=>n.game.players[e]?.fog;return{width:n.width,height:n.height,enabled:i,get version(){if(!i)return o;const c=n.tick;if(c!==s){s=c;const l=a(),u=l?oT(l.explored):0;u!==r&&(r=u,o++)}return o},cellState(c,l){return xo(n,e,c,l)?It.Visible:yo(n,e,c,l)?t==="shroud"?It.Visible:It.Explored:It.Unexplored}}}const ff=[58,78,44],cT=[64,60,54],lT=[24,46,78],ga=[196,168,64];function uT(n){switch(n){case In.Clear:return ff;case In.Blocked:return cT;case In.Water:return lT;default:return ff}}function fT(n,e,t){if(e<=0||t<=0)return n;const i=Math.min(1,e/t);return[Math.round(n[0]+(ga[0]-n[0])*i),Math.round(n[1]+(ga[1]-n[1])*i),Math.round(n[2]+(ga[2]-n[2])*i)]}function df(n,e,t){return fT(uT(n),e,t)}function dT(n,e,t,i){const s=Math.max(1,n),r=Math.max(1,e),o=Math.min(t/s,i/r),a=o*s,c=o*r,l=(t-a)/2,u=(i-c)/2;return{scale:o,offsetX:l,offsetY:u,drawW:a,drawH:c}}function Sc(n,e,t){return{px:t.offsetX+n*t.scale,py:t.offsetY+e*t.scale}}function _a(n,e,t,i,s){const r=Math.floor((n-t.offsetX)/t.scale),o=Math.floor((e-t.offsetY)/t.scale);return{cellX:Math.max(0,Math.min(i-1,r)),cellY:Math.max(0,Math.min(s-1,o))}}function hT(n,e){if(n.length===0)return null;let t=1/0,i=1/0,s=-1/0,r=-1/0;for(const h of n)h.x<t&&(t=h.x),h.y<i&&(i=h.y),h.x>s&&(s=h.x),h.y>r&&(r=h.y);if(!Number.isFinite(t)||s<t||r<i)return null;const o=Sc(t,i,e),a=Sc(s+1,r+1,e),c=e.offsetX,l=e.offsetY,u=e.offsetX+e.drawW,f=e.offsetY+e.drawH,d=Math.max(c,Math.min(o.px,u)),m=Math.max(l,Math.min(o.py,f)),g=Math.max(c,Math.min(a.px,u)),_=Math.max(l,Math.min(a.py,f));return{x:d,y:m,w:Math.max(1,g-d),h:Math.max(1,_-m)}}const pT={enabled:!1,cellState:()=>It.Visible},yr=[5,6,10],mT=sd;function gT(n,e){switch(e){case It.Visible:return n;case It.Explored:{const t=mT;return[Math.round(n[0]+(yr[0]-n[0])*t),Math.round(n[1]+(yr[1]-n[1])*t),Math.round(n[2]+(yr[2]-n[2])*t)]}default:return yr}}function _T(n,e,t,i,s,r){if(!n.enabled||e)return!0;for(let o=0;o<r;o++)for(let a=0;a<s;a++)if(n.cellState(t+a,i+o)===It.Visible)return!0;return!1}const jc=3e3;class no{pings=[];static CAP=8;push(e,t,i=jc){this.pings.push({cell:{x:e.x,y:e.y},expiresAtMs:t+i}),this.pings.length>no.CAP&&this.pings.splice(0,this.pings.length-no.CAP)}live(e){return this.pings.length>0&&(this.pings=this.pings.filter(t=>t.expiresAtMs>e)),this.pings.slice()}hasLive(e){return this.live(e).length>0}reset(){this.pings=[]}}function vT(n,e,t=jc){if(t<=0)return 0;const i=n-e;return i<=0?0:i>=t?1:i/t}const xT="NARADR",hf=40,yT=4,ST=40,MT=208;class ET{constructor(e,t,i,s,r=168,o=120){this.map=t,this.renderer=i,this.houseColorFor=s,this.sizeW=r,this.sizeH=o,this.canvas=document.createElement("canvas"),this.canvas.width=r,this.canvas.height=o,this.canvas.className="minimap-canvas",this.canvas.title="Radar — click or drag to move the view",e.appendChild(this.canvas),this.ctx=this.canvas.getContext("2d"),this.layout=dT(t.width,t.height,r,o),this.baseRgb=new Uint8ClampedArray(r*o*3),this.oreSnapshot=Uint16Array.from(t.oreByCell),this.terrainBuf=this.paintTerrain(),this.terrainCtx=this.terrainBuf.getContext("2d"),this.fogBuf=document.createElement("canvas"),this.fogBuf.width=r,this.fogBuf.height=o,this.compositeBuf=document.createElement("canvas"),this.compositeBuf.width=r,this.compositeBuf.height=o,this.compositeCtx=this.compositeBuf.getContext("2d"),this.noiseBuf=this.paintNoise(),this.installInput()}map;renderer;houseColorFor;sizeW;sizeH;canvas;ctx;terrainBuf;noiseBuf;layout;frame=0;lastRadar=null;pingQueue;compositeBuf;radarOffline=!1;oreSnapshot;fog=pT;baseRgb;fogBuf;compositeCtx;terrainCtx;setFog(e){this.fog=e}setPingQueue(e){this.pingQueue=e}paintTerrain(){const e=document.createElement("canvas");e.width=this.sizeW,e.height=this.sizeH;const t=e.getContext("2d"),i=t.createImageData(this.sizeW,this.sizeH),s=i.data;for(let r=0;r<this.sizeH;r++)for(let o=0;o<this.sizeW;o++){const{cellX:a,cellY:c}=_a(o,r,this.layout,this.map.width,this.map.height),l=o>=this.layout.offsetX&&o<this.layout.offsetX+this.layout.drawW,u=r>=this.layout.offsetY&&r<this.layout.offsetY+this.layout.drawH,f=(r*this.sizeW+o)*4;if(!l||!u){s[f]=4,s[f+1]=6,s[f+2]=10,s[f+3]=255;continue}const d=c*this.map.width+a,m=this.map.sim.cells[d]??0,g=this.map.oreByCell[d]??0,[_,h,p]=df(m,g,hf);s[f]=_,s[f+1]=h,s[f+2]=p,s[f+3]=255;const y=(r*this.sizeW+o)*3;this.baseRgb[y]=_,this.baseRgb[y+1]=h,this.baseRgb[y+2]=p}return t.putImageData(i,0,0),e}repaintOre(e){const t=e.game.global.oreByCell,i=this.map.width,s=this.map.height;let r=!1;for(let o=0;o<t.length;o++){const a=t[o];if(a===this.oreSnapshot[o])continue;this.oreSnapshot[o]=a;const c=o%i,l=o/i|0;if(c>=i||l>=s)continue;const u=this.map.sim.cells[o]??0,[f,d,m]=df(u,a,hf),g=Math.round(this.layout.offsetX+c*this.layout.scale),_=Math.round(this.layout.offsetY+l*this.layout.scale),h=Math.round(this.layout.offsetX+(c+1)*this.layout.scale),p=Math.round(this.layout.offsetY+(l+1)*this.layout.scale);this.terrainCtx.fillStyle=`rgb(${f},${d},${m})`,this.terrainCtx.fillRect(g,_,Math.max(1,h-g),Math.max(1,p-_));for(let y=_;y<Math.max(_+1,p);y++)for(let x=g;x<Math.max(g+1,h);x++){if(x<0||y<0||x>=this.sizeW||y>=this.sizeH)continue;const b=(y*this.sizeW+x)*3;this.baseRgb[b]=f,this.baseRgb[b+1]=d,this.baseRgb[b+2]=m}r=!0}return r}paintFog(){const e=this.fogBuf.getContext("2d"),t=e.createImageData(this.sizeW,this.sizeH),i=t.data;for(let s=0;s<this.sizeH;s++)for(let r=0;r<this.sizeW;r++){const o=r>=this.layout.offsetX&&r<this.layout.offsetX+this.layout.drawW,a=s>=this.layout.offsetY&&s<this.layout.offsetY+this.layout.drawH,c=(s*this.sizeW+r)*4;if(!o||!a){i[c+3]=0;continue}const{cellX:l,cellY:u}=_a(r,s,this.layout,this.map.width,this.map.height),f=this.fog.cellState(l,u);if(f!==It.Unexplored){i[c+3]=0;continue}const d=(s*this.sizeW+r)*3,[m,g,_]=gT([this.baseRgb[d],this.baseRgb[d+1],this.baseRgb[d+2]],f);i[c]=m,i[c+1]=g,i[c+2]=_,i[c+3]=255}e.putImageData(t,0,0)}paintNoise(){const e=document.createElement("canvas");e.width=this.sizeW,e.height=this.sizeH;const t=e.getContext("2d"),i=t.createImageData(this.sizeW,this.sizeH),s=i.data;let r=305441741;for(let o=0;o<this.sizeW*this.sizeH;o++){r=Math.imul(r,1664525)+1013904223>>>0;const a=20+(r>>>24)%60,c=o*4;s[c]=a,s[c+1]=a,s[c+2]=a,s[c+3]=255}return t.putImageData(i,0,0),e}radarState(e){let t=!1;for(const s of e.entities.valuesInOrder())if(!(s.owner!==Be||s.state===2)&&e.types.nameOf(s.typeId)===xT){t=!0;break}return t?e.game.players[Be].power.isLowPower?"unpowered":"live":"offline"}update(e){const t=this.radarState(e);this.radarOffline=t!=="live";const i=this.frame%yT===0;this.frame++;const s=this.ctx;if(t!=="live"){t!==this.lastRadar&&(s.drawImage(this.noiseBuf,0,0),this.canvas.classList.toggle("offline",t==="offline"),this.canvas.classList.toggle("unpowered",t==="unpowered")),this.lastRadar=t;return}(i||t!==this.lastRadar)&&(this.canvas.classList.remove("offline"),this.canvas.classList.remove("unpowered"),this.rebuildComposite(e)),this.lastRadar=t,s.drawImage(this.compositeBuf,0,0);const r=this.currentViewportRect();r&&(s.strokeStyle="rgba(255,255,255,0.85)",s.lineWidth=1,s.strokeRect(r.x+.5,r.y+.5,r.w-1,r.h-1)),this.drawPings()}drawPings(){const e=this.pingQueue;if(!e)return;const t=typeof performance<"u"?performance.now():Date.now(),i=e.live(t);if(i.length===0)return;const s=this.ctx;for(const r of i){const o=vT(r.expiresAtMs,t,jc);if(o<=0)continue;const{px:a,py:c}=Sc(r.cell.x,r.cell.y,this.layout),l=2+(1-o)*6;s.beginPath(),s.arc(a,c,l,0,Math.PI*2),s.strokeStyle=`rgba(255, 60, 50, ${(.35+.55*o).toFixed(3)})`,s.lineWidth=1.5,s.stroke()}}rebuildComposite(e){this.repaintOre(e);const t=this.compositeCtx;t.drawImage(this.terrainBuf,0,0),this.fog.enabled&&(this.paintFog(),t.drawImage(this.fogBuf,0,0));for(const i of e.entities.valuesInOrder()){if(i.state===2)continue;const s=Math.floor(i.posX/oe),r=Math.floor(i.posY/oe),o=this.buildingDefOf(e,i.typeId),a=o?.foundation.w??1,c=o?.foundation.h??1;if(!_T(this.fog,i.owner===Be,s,r,a,c))continue;const l=this.layout.offsetX+s*this.layout.scale,u=this.layout.offsetY+r*this.layout.scale,f=this.houseColorFor(i.owner),[d,m,g]=f.light;t.fillStyle=`rgb(${d},${m},${g})`;const _=Math.max(1,Math.round(this.layout.scale))+(o?1:0);t.fillRect(Math.round(l),Math.round(u),_,_)}}buildingDefOf(e,t){const i=e.types.nameOf(t);if(i!==void 0)return e.rules.buildings.get(i.toUpperCase())}currentViewportRect(){const t=ST,i=Math.max(1,window.innerWidth-MT),s=Math.max(t+1,window.innerHeight),r=[this.renderer.pickCell(0,t),this.renderer.pickCell(i,t),this.renderer.pickCell(0,s),this.renderer.pickCell(i,s)];return hT(r,this.layout)}installInput(){let e=!1;const t=i=>{if(this.radarOffline)return;const s=this.canvas.getBoundingClientRect(),r=(i.clientX-s.left)/s.width*this.sizeW,o=(i.clientY-s.top)/s.height*this.sizeH,{cellX:a,cellY:c}=_a(r,o,this.layout,this.map.width,this.map.height);this.renderer.centerOnCell(a,c)};this.canvas.addEventListener("pointerdown",i=>{i.pointerType==="mouse"||this.radarOffline||(i.preventDefault(),this.canvas.setPointerCapture(i.pointerId),t(i))}),this.canvas.addEventListener("pointermove",i=>{i.pointerType!=="mouse"&&this.canvas.hasPointerCapture(i.pointerId)&&t(i)}),this.canvas.addEventListener("mousedown",i=>{i.button===0&&!this.radarOffline&&(e=!0,t(i))}),window.addEventListener("mousemove",i=>{e&&t(i)}),window.addEventListener("mouseup",()=>{e=!1}),this.canvas.addEventListener("contextmenu",i=>i.preventDefault())}}function bT(n,e){const t=n.entities.get(e);if(!t||t.owner!==Be||t.state===2)return;const i=n.types.nameOf(t.typeId),s=i?st(n.rules,i):void 0;if(s)return yh(s.factoryKind)}function TT(n,e){let t;for(const d of e){t=d;break}if(t===void 0)return null;const i=bT(n,t);if(i===void 0)return null;const s=zd(n,Be,i);if(s===void 0)return null;const r=n.entities.get(t);if(!r)return null;const o=n.types.nameOf(r.typeId),a=o?st(n.rules,o):void 0,c=a?.foundation.w??1,l=a?.foundation.h??1,u={x:r.cellX+(c-1)/2,y:r.cellY+(l-1)/2},f={x:s.x/oe,y:s.y/oe};return{queueKind:i,factoryCell:u,rallyCell:f}}class AT{constructor(e,t,i){this.container=e,this.renderer=t,this.input=i,this.line=document.createElement("div"),this.line.className="rally-line",this.line.style.display="none",this.container.appendChild(this.line),this.flag=document.createElement("div"),this.flag.className="rally-flag",this.flag.style.display="none",this.container.appendChild(this.flag)}container;renderer;input;flag;line;update(e){const t=TT(e,this.input.selected);if(!t){this.flag.style.display="none",this.line.style.display="none";return}const i=this.renderer.cellToClient(t.rallyCell.x,t.rallyCell.y),s=this.renderer.cellToClient(t.factoryCell.x,t.factoryCell.y);this.flag.style.display="block",this.flag.style.left=`${i.px}px`,this.flag.style.top=`${i.py}px`;const r=i.px-s.px,o=i.py-s.py,a=Math.sqrt(r*r+o*o),c=Math.atan2(o,r)*180/Math.PI;this.line.style.display="block",this.line.style.left=`${s.px}px`,this.line.style.top=`${s.py}px`,this.line.style.width=`${a}px`,this.line.style.transform=`rotate(${c}deg)`}}class wT{constructor(e,t,i){this.input=t,this.canvas=i,this.box=document.createElement("div"),this.box.className="band-box",this.box.style.display="none",e.appendChild(this.box)}input;canvas;box;lastCursor="";update(){const e=this.input.bandBox;e&&(e.w>2||e.h>2)?(this.box.style.display="block",this.box.style.left=`${e.x}px`,this.box.style.top=`${e.y}px`,this.box.style.width=`${e.w}px`,this.box.style.height=`${e.h}px`):this.box.style.display="none";const t=this.input.cursorMode();t!==this.lastCursor&&(this.lastCursor=t,this.canvas.dataset.cursor=t)}}const CT=60,RT=30;function IT(n){const e=Number.isFinite(n)&&n>0?n:1;return{w:CT*e,h:RT*e}}function PT(n,e){return n&&e}class DT{constructor(e,t,i){this.container=e,this.renderer=t,this.input=i}container;renderer;input;pool=[];update(e){const t=this.input.placement;if(!t){this.hideAll();return}const i=st(e.rules,t.typeName);if(!i){this.hideAll();return}const s=Vi(e,Be,t.typeName,t.cellX,t.cellY),r=go(t.cellX,t.cellY,i.foundation.w,i.foundation.h);for(;this.pool.length<r.length;){const a=document.createElement("div");a.className="ghost-cell",this.container.appendChild(a),this.pool.push(a)}const o=IT(this.renderer.zoomLevel());for(let a=0;a<this.pool.length;a++){const c=this.pool[a],l=r[a];if(!l){c.style.display="none";continue}const{px:u,py:f}=this.renderer.cellToClient(l.x+.5,l.y+.5),d=s.perCellValidity[a],m=PT(s.ok,d?d.ok:!1);c.style.display="block",c.style.left=`${u}px`,c.style.top=`${f}px`,c.style.width=`${o.w}px`,c.style.height=`${o.h}px`,c.style.marginLeft=`${-o.w/2}px`,c.style.marginTop=`${-o.h/2}px`,c.classList.toggle("ok",m),c.classList.toggle("bad",!m)}}hideAll(){for(const e of this.pool)e.style.display="none"}}function ys(n,e,t,i){if(!e||!e.fogEnabled)return!0;const s=Math.floor(t/oe),r=Math.floor(i/oe);return e.mode==="shroud"?yo(n,e.localPlayer,s,r):xo(n,e.localPlayer,s,r)}const Sr={ShotFired:"ShotFired",ProjectileImpact:"ProjectileImpact",UnitKilled:"UnitKilled",BuildingDestroyed:"BuildingDestroyed"};function io(n){const e={};for(const t of n.split(" ")){const i=t.indexOf("=");i>0&&(e[t.slice(0,i)]=t.slice(i+1))}return e}const LT=new Set(["SA","SA2","SAPML","SMALLARMS","HARVWH"]);function UT(n,e){const t=e.trim().toUpperCase();return t===""||LT.has(t)?{art:n.impactSmall,scale:1}:{art:n.impactLarge,scale:.6}}function NT(n){const e=/^([A-Za-z][A-Za-z0-9]*)#/.exec(n);return e?e[1]:""}const OT=.7;function FT(n,e,t){const i=!!n.rules?.units;return(t&&i?Ye(n.rules,t.toUpperCase()):void 0)?.isInfantry?{art:e.impactSmall,scale:OT}:{art:e.impactLarge,scale:zT}}function BT(n){const e=n.eventsDropped;return typeof e=="number"&&e>0?e:0}const kT=90,HT=16768358,zT=1,GT=1.4;class VT{effects;art;lastScan=0;lastImpact;fog;constructor(e,t,i){this.effects=e,this.art=t,this.fog=i}pump(e,t){const i=e.events,s=BT(e);s+i.length<this.lastScan&&(this.lastScan=0),this.lastImpact=void 0;const r=Math.max(0,Math.min(this.lastScan-s,i.length));for(let o=r;o<i.length;o++){const a=i[o];switch(a.kind){case Sr.ShotFired:this.onShotFired(e,a.detail,t);break;case Sr.ProjectileImpact:this.onImpact(e,a.detail,t);break;case Sr.UnitKilled:{const{art:c,scale:l}=FT(e,this.art,NT(a.detail));this.onDeath(e,l,c,t);break}case Sr.BuildingDestroyed:this.onDeath(e,GT,this.art.explosionBig??this.art.impactLarge,t);break}}this.lastScan=s+i.length}onShotFired(e,t,i){const s=io(t),r=Number(s.x),o=Number(s.y),a=Number(s.f);if(!Number.isFinite(r)||!Number.isFinite(o)||!ys(e,this.fog,r,o))return;this.effects.spawnFlash(this.art.flash,r,o,Number.isFinite(a)?a:0,i);const c=Number(s.t);if(Number.isFinite(c)){const l=e.entities.get(c);if(l!==void 0){const u=xc(e,l);this.effects.spawnTracer(r,o,u.x,u.y,Number.isFinite(a)?a:0,kT,HT,i)}}}onImpact(e,t,i){const s=io(t),r=Number(s.x),o=Number(s.y);if(!Number.isFinite(r)||!Number.isFinite(o)||(this.lastImpact={x:r,y:o},!ys(e,this.fog,r,o)))return;const{art:a,scale:c}=UT(this.art,s.wh??"");this.effects.spawnExplosion("impact",a,r,o,c,i)}onDeath(e,t,i,s){const r=this.lastImpact;r!==void 0&&ys(e,this.fog,r.x,r.y)&&this.effects.spawnExplosion("death",i,r.x,r.y,t,s)}reset(){this.lastScan=0,this.lastImpact=void 0,this.effects.clear()}}const WT=15,pf={victory:"Victory",defeat:"Defeat"};function XT(n){const e=/^p(\d+)(?:\s|$)/.exec(n);return e?Number.parseInt(e[1],10):-1}function YT(n){const e=/#(\d+)/.exec(n);return e?Number.parseInt(e[1],10):-1}function $T(n){const e=/([+-]?\d+)\s*$/.exec(n.trim());return e?Number.parseInt(e[1],10):0}function qT(n,e,t,i,s){const r=XT(t);switch(e){case"UnitReady":r===i&&n.unitsBuilt++;break;case"CreditsChanged":if(r===i){const o=$T(t);o>0&&(n.creditsEarned+=o)}break;case"UnitKilled":case"BuildingDestroyed":s.has(YT(t))&&n.unitsLost++;break}}function Mh(n){const e=Math.floor(n/WT),t=Math.floor(e/60),i=e%60;return`${t}:${i<10?"0":""}${i}`}function KT(n,e){return[["Duration",Mh(e)],["Units & structures built",String(n.unitsBuilt)],["Units & structures lost",String(n.unitsLost)],["Credits earned",String(n.creditsEarned)]]}class jT{constructor(e,t,i,s){this.localPlayer=t,this.sound=i,this.manifest=s,this.root=document.createElement("div"),this.root.className="match-over",this.root.style.display="none",this.title=document.createElement("div"),this.title.className="match-over-title",this.statsEl=document.createElement("div"),this.statsEl.className="match-over-stats";const r=document.createElement("button");r.className="match-over-dismiss",r.textContent="Continue watching",r.addEventListener("click",()=>{this.dismissed=!0,this.root.style.display="none"});const o=document.createElement("div");o.className="match-over-panel";const a=document.createElement("button");a.textContent="再战一局",a.onclick=()=>location.reload();const c=document.createElement("button");c.textContent="返回大厅",c.onclick=()=>location.replace(location.pathname),o.append(this.title,this.statsEl,a,c),this.root.append(o),e.appendChild(this.root)}localPlayer;sound;manifest;root;title;statsEl;consumedAbs=0;localIds=new Set;countedBuildings=new Set;buildingsSeeded=!1;stats={unitsBuilt:0,unitsLost:0,creditsEarned:0};shown=!1;dismissed=!1;fold(e){const t=e.events,i=_h(e);i+t.length<this.consumedAbs&&this.reset();const s=vh(this.consumedAbs,t.length,i);for(let o=s;o<t.length;o++){const a=t[o];this.tally(a.kind,a.detail)}this.consumedAbs=i+t.length;const r=new Set;for(const o of e.entities.valuesInOrder())o.owner===this.localPlayer&&(r.add(o.id),this.isBuilding(e,o.typeId)&&(this.countedBuildings.has(o.id)||(this.countedBuildings.add(o.id),this.buildingsSeeded&&this.stats.unitsBuilt++)));this.buildingsSeeded=!0,this.localIds=r}isBuilding(e,t){const i=e.types.nameOf(t);return i!==void 0&&e.rules.buildings.has(i.toUpperCase())}tally(e,t){qT(this.stats,e,t,this.localPlayer,this.localIds)}visible(){return this.shown&&!this.dismissed}update(e){if(this.fold(e),this.dismissed)return;const t=e.game.global;if(!t.matchOver||this.shown)return;this.shown=!0;const i=t.winner===this.localPlayer;this.title.textContent=i?"战斗胜利":"基地失守",this.title.classList.toggle("victory",i),this.title.classList.toggle("defeat",!i),this.statsEl.replaceChildren(...this.renderStats(e.tick)),this.root.style.display="flex",this.playEva(i?pf.victory:pf.defeat)}renderStats(e){return KT(this.stats,e).map(([t,i])=>{const s=document.createElement("div");s.className="match-over-stat";const r=document.createElement("span");r.className="match-over-stat-label",r.textContent={Duration:"战斗用时","Units & structures built":"建造与生产","Units & structures lost":"战损","Credits earned":"资金收入"}[t]??t;const o=document.createElement("span");return o.className="match-over-stat-value",o.textContent=i,s.append(r,o),s})}playEva(e){if(this.sound===void 0||this.manifest===void 0)return;const t=this.manifest.eva[e];t&&this.sound.playEva(t,{priority:!0})}reset(){this.consumedAbs=0,this.localIds=new Set,this.countedBuildings=new Set,this.buildingsSeeded=!1,this.stats.unitsBuilt=0,this.stats.unitsLost=0,this.stats.creditsEarned=0,this.shown=!1,this.dismissed=!1,this.root.style.display="none"}}const ZT=.9,JT=.7,va=.35,QT=150,eA=3,Eh="vanguard.music.muted";function tA(){const n=globalThis;return n.AudioContext??n.webkitAudioContext}class nA{ctx;evaGain;sfxGain;musicGain;buffers=new Map;pending=new Map;evaQueue=[];evaPlaying=!1;evaCurrent="";evaGen=0;evaSource;lastSfxAt=new Map;musicSource;musicName="";musicMuted=!1;playlist=[];playlistIndex=0;musicGen=0;baseUrl;constructor(e=""){this.baseUrl=e;const t=tA();if(!t){this.ctx=void 0,this.evaGain=this.sfxGain=this.musicGain=void 0;return}try{this.ctx=new t,this.evaGain=this.ctx.createGain(),this.sfxGain=this.ctx.createGain(),this.musicGain=this.ctx.createGain(),this.evaGain.gain.value=ZT,this.sfxGain.gain.value=JT,this.musicGain.gain.value=va,this.evaGain.connect(this.ctx.destination),this.sfxGain.connect(this.ctx.destination),this.musicGain.connect(this.ctx.destination)}catch{this.ctx=void 0,this.evaGain=this.sfxGain=this.musicGain=void 0}this.musicMuted=iA(),this.musicGain&&(this.musicGain.gain.value=this.musicMuted?0:va)}active(e){this.ctx&&(e?this.ctx.resume().catch(()=>{}):this.ctx.suspend().catch(()=>{}))}get available(){return this.ctx!==void 0}get muted(){return this.musicMuted}unlockOnGesture(e=globalThis){if(!this.ctx)return;const t=()=>{this.ctx?.resume(),e.removeEventListener("pointerdown",t),e.removeEventListener("keydown",t)};e.addEventListener("pointerdown",t),e.addEventListener("keydown",t)}async load(e){if(!this.ctx)return;const t=this.buffers.get(e);if(t)return t;const i=this.pending.get(e);if(i)return i;const s=(async()=>{try{const r=await fetch(this.baseUrl==="."?"./audio/"+encodeURIComponent(e)+".wav":`${this.baseUrl}/assets/audio/${encodeURIComponent(e)}`);if(!r.ok)return;const o=await r.arrayBuffer(),a=await this.ctx.decodeAudioData(o);return this.buffers.set(e,a),a}catch{return}finally{this.pending.delete(e)}})();return this.pending.set(e,s),s}playBuffer(e,t,i){if(!this.ctx)return;const s=this.ctx.createBufferSource();return s.buffer=e,s.loop=i,s.connect(t),s.start(),s}playEva(e,t){if(!(!this.ctx||!e)&&!(this.evaCurrent===e||this.evaQueue.includes(e))){if(t?.priority){this.evaQueue.length=0,this.evaQueue.push(e),this.evaGen++,this.stopEvaCurrent(),this.evaPlaying=!1,this.drainEva();return}this.evaQueue.length>=eA||(this.evaQueue.push(e),this.evaPlaying||this.drainEva())}}async drainEva(){if(!this.ctx||this.evaGain===void 0)return;const e=this.evaGen;for(this.evaPlaying=!0;this.evaQueue.length>0&&e===this.evaGen;){const t=this.evaQueue.shift();this.evaCurrent=t;const i=await this.load(t);if(e!==this.evaGen)return;if(i&&(await new Promise(s=>{if(this.evaSource=this.playBuffer(i,this.evaGain,!1),!this.evaSource)return s();this.evaSource.onended=()=>s()}),e!==this.evaGen))return}this.evaCurrent="",this.evaSource=void 0,this.evaPlaying=!1}stopEvaCurrent(){if(this.evaSource){this.evaSource.onended=null;try{this.evaSource.stop()}catch{}this.evaSource=void 0}this.evaCurrent=""}clearEva(){this.evaQueue.length=0,this.evaGen++,this.stopEvaCurrent(),this.evaPlaying=!1}playSfx(e){if(!this.ctx||this.sfxGain===void 0||!e)return;const t=this.now(),i=this.lastSfxAt.get(e)??-1/0;t-i<QT||(this.lastSfxAt.set(e,t),this.load(e).then(s=>{s&&this.playBuffer(s,this.sfxGain,!1)}))}playMusic(e){if(!this.ctx||this.musicGain===void 0||!e||this.musicName===e&&this.musicSource&&this.playlist.length===0)return;this.stopMusic(),this.playlist=[];const t=this.musicGen;this.musicName=e,this.load(e).then(i=>{i&&t===this.musicGen&&this.musicName===e&&!this.musicSource&&(this.musicSource=this.playBuffer(i,this.musicGain,!0))})}playPlaylist(e){if(!this.ctx||this.musicGain===void 0)return;const t=e.filter(Boolean);t.length!==0&&(this.stopMusic(),this.playlist=[...t],this.playlistIndex=0,this.startPlaylistTrack())}startPlaylistTrack(){if(this.musicGain===void 0||this.playlist.length===0)return;const e=this.musicGen,t=this.playlist[this.playlistIndex%this.playlist.length];this.musicName=t,this.load(t).then(i=>{if(e!==this.musicGen||this.musicSource)return;if(!i){this.advancePlaylist(e);return}const s=this.playBuffer(i,this.musicGain,!1);this.musicSource=s,s&&(s.onended=()=>this.advancePlaylist(e))})}advancePlaylist(e){e===this.musicGen&&(this.musicSource=void 0,this.playlist.length!==0&&(this.playlistIndex=(this.playlistIndex+1)%this.playlist.length,this.startPlaylistTrack()))}stopMusic(){if(this.musicGen++,this.playlist=[],this.musicSource){this.musicSource.onended=null;try{this.musicSource.stop()}catch{}this.musicSource=void 0}}toggleMusicMute(){return this.musicMuted=!this.musicMuted,this.musicGain&&(this.musicGain.gain.value=this.musicMuted?0:va),sA(this.musicMuted),this.musicMuted}now(){return typeof performance<"u"?performance.now():Date.now()}}function iA(){try{return globalThis.localStorage?.getItem(Eh)==="1"}catch{return!1}}function sA(n){try{globalThis.localStorage?.setItem(Eh,n?"1":"0")}catch{}}const Kt={ProductionComplete:"ProductionComplete",UnitReady:"UnitReady",LowPower:"LowPower",UnitKilled:"UnitKilled",BuildingDestroyed:"BuildingDestroyed",ShotFired:"ShotFired",ProjectileImpact:"ProjectileImpact",UnitPromoted:"UnitPromoted",CannotDeploy:"CannotDeploy",SilosNeeded:"SilosNeeded",ProductionStarted:"ProductionStarted",ProductionPaused:"ProductionPaused"},rA=new Set(["SA","SA2","SAPML","SMALLARMS","HARVWH"]),oA=12e4,bh=5e3,aA=bh,cA=2e3,lA=8e3;function uA(n){const e=/^p(\d+)(?:\s|$)/.exec(n);return e?Number.parseInt(e[1],10):-1}function xa(n){const e=/#(\d+)/.exec(n);return e?Number.parseInt(e[1],10):-1}function fA(n){return rA.has(n.toUpperCase())?"impactSmall":"impactLarge"}function dA(n){const e=n.trim().split(/\s+/).filter(Boolean);return(e[0]!==void 0&&/^p\d+$/.test(e[0])?e.slice(1):e)[0]??""}function hA(n){const e=n.trim().split(/\s+/).filter(Boolean);return e[e.length-1]??""}function pA(n){const e=n.eventsDropped;return typeof e=="number"&&e>0?e:0}class mA{constructor(e,t,i,s,r){this.sound=e,this.manifest=t,this.localPlayer=i,this.fog=s,this.pings=r}sound;manifest;localPlayer;fog;pings;lastScan=0;localIds=new Set;baseAttackReadyAt=0;fundsStallReadyAt=0;silosNeededReadyAt=0;cannotDeployReadyAt=0;pingReadyAt=0;pump(e,t){const i=e.events,s=pA(e);s+i.length<this.lastScan&&(this.lastScan=0);const r=Math.max(0,Math.min(this.lastScan-s,i.length));for(let o=r;o<i.length;o++){const a=i[o];this.handle(a.kind,a.detail,e,t)}this.lastScan=s+i.length,this.snapshotLocalIds(e)}handle(e,t,i,s){switch(e){case Kt.ProductionComplete:this.isLocalScoped(t)&&this.eva("ConstructionComplete");break;case Kt.UnitReady:this.isLocalScoped(t)&&this.eva("UnitReady");break;case Kt.LowPower:this.isLocalScoped(t)&&this.eva("LowPower");break;case Kt.UnitKilled:this.wasLocal(xa(t))&&(this.eva("UnitLost"),this.baseUnderAttack(s,Lr(t)));break;case Kt.BuildingDestroyed:{const r=this.wasLocal(xa(t));(r||this.cellAudible(i,Lr(t)))&&this.sfx(this.manifest.effects.explosionBig??this.manifest.effects.impactLarge),r&&this.baseUnderAttack(s,Lr(t));break}case Kt.ShotFired:this.onShot(t,i);break;case Kt.ProjectileImpact:{const r=io(t);this.impactAudible(i,r)&&this.sfx(this.manifest.effects[fA(r.wh??"")]);break}case Kt.UnitPromoted:this.wasLocal(xa(t))&&this.eva("UnitPromoted");break;case Kt.CannotDeploy:this.isLocalScoped(t)&&this.cannotDeploy(s);break;case Kt.SilosNeeded:this.isLocalScoped(t)&&this.silosNeeded(s);break;case Kt.ProductionStarted:this.isLocalScoped(t)&&this.onProductionStarted(t,i);break;case Kt.ProductionPaused:this.isLocalScoped(t)&&hA(t)==="funds"&&this.fundsStall(s);break}}onProductionStarted(e,t){const i=dA(e);if(!i)return;const s=ss(t.rules,i);s===Oe.Infantry?this.eva("Training"):(s===Oe.Building||s===Oe.Defense)&&this.eva("Building")}fundsStall(e){e<this.fundsStallReadyAt||(this.fundsStallReadyAt=e+bh,this.eva("InsufficientFunds"))}silosNeeded(e){e<this.silosNeededReadyAt||(this.silosNeededReadyAt=e+aA,this.eva("SilosNeeded"))}cannotDeploy(e){e<this.cannotDeployReadyAt||(this.cannotDeployReadyAt=e+cA,this.eva("CannotDeploy"))}onShot(e,t){const i=io(e),s=Number(i.a);let r=!1;if(Number.isFinite(s)){const c=t.entities.get(s);c&&c.owner===this.localPlayer&&(r=!0)}if(!r&&!this.shotAudible(t,i))return;const o=(i.w??"").toUpperCase(),a=this.manifest.weapons[o];a&&this.sfx(a)}fogGateOff(){return this.fog===void 0||!this.fog.fogEnabled}cellAudible(e,t){return this.fogGateOff()?!0:t===null?!1:ys(e,this.fog,t.x*oe,t.y*oe)}impactAudible(e,t){return this.leptonAudible(e,t)}shotAudible(e,t){return this.leptonAudible(e,t)}leptonAudible(e,t){if(this.fogGateOff())return!0;const i=Number(t.x),s=Number(t.y);return!Number.isFinite(i)||!Number.isFinite(s)?!1:ys(e,this.fog,i,s)}baseUnderAttack(e,t=null){t!==null&&e>=this.pingReadyAt&&(this.pingReadyAt=e+lA,this.pings?.push(t,e)),!(e<this.baseAttackReadyAt)&&(this.baseAttackReadyAt=e+oA,this.eva("BaseUnderAttack"))}eva(e){const t=this.manifest.eva[e];t&&this.sound.playEva(t)}sfx(e){e&&this.sound.playSfx(e)}isLocalScoped(e){const t=uA(e);return t<0||t===this.localPlayer}wasLocal(e){return e>=0&&this.localIds.has(e)}snapshotLocalIds(e){const t=new Set;for(const i of e.entities.valuesInOrder())i.owner===this.localPlayer&&t.add(i.id);this.localIds=t}reset(){this.lastScan=0,this.localIds=new Set,this.baseAttackReadyAt=0,this.fundsStallReadyAt=0,this.silosNeededReadyAt=0,this.cannotDeployReadyAt=0,this.pingReadyAt=0,this.sound.clearEva()}}const gA=new Set([ie.MoveEntity,ie.AttackMove,ie.Harvest]),_A=new Set([ie.AttackEntity]);class vA{constructor(e,t,i){this.sound=e,this.manifest=t,this.localPlayer=i}sound;manifest;localPlayer;lastSelectionSig="";pickCounter=0;onFrame(e,t){const i=[...t].sort((c,l)=>c-l),s=i.join(",");if(s===this.lastSelectionSig)return;const r=new Set(this.lastSelectionSig===""?[]:this.lastSelectionSig.split(",").map(Number));if(this.lastSelectionSig=s,t.size===0||!i.some(c=>!r.has(c)))return;const a=this.primaryType(e,t);a&&this.play(a,"select")}onOrders(e,t){let i=-1,s=!1;for(const o of t){if(o.playerIndex!==this.localPlayer)continue;const a=gA.has(o.kind),c=_A.has(o.kind);if(!a&&!c)continue;const l=o.entityId;if(typeof l=="number"){i=l,s=c;break}}if(i<0)return;const r=this.typeOf(e,i);r&&this.play(r,s?"attack":"move")}primaryType(e,t){let i=1/0;for(const s of t)s<i&&(i=s);return Number.isFinite(i)?this.typeOf(e,i):void 0}typeOf(e,t){const i=e.entities.get(t);if(i)return e.types.nameOf(i.typeId)?.toUpperCase()}play(e,t){const i=this.manifest.units[e];if(!i)return;const s=t==="attack"?i.attack??i.move:i[t];s&&this.sound.playSfx(this.rotate(s))}rotate(e){if(!e.includes(","))return e;const t=e.split(",").map(i=>i.trim()).filter(Boolean);return t.length===0?e:t[this.pickCounter++%t.length]}}const Th=30,Ur=1e3/Vc;function xA(n,e=Th){const t=Math.min(Math.floor(n/Ur),e);let i=n-t*Ur;const s=Ur*e;return i>s&&(i=s),{ticks:t,accAfter:i}}function Ah(n){return!Number.isFinite(n)||n<=0?1:n>4?4:n}function ya(n){return Ur/Ah(n)}function yA(n,e,t=!0,i=1){let s=0,r=!0,o=performance.now(),a=0;const c=Ah(i),l=Math.ceil(Th*c),u=()=>{if(!r)return;const _=globalThis;_.__loopSteps=(_.__loopSteps??0)+1;const h=performance.now();if(e.isPaused?.()){o=h;return}a+=Math.min(h-o,300)*(e.liveSpeed?.()??c),o=h;const p=xA(a,l);for(let y=0;y<p.ticks;y++){const x=e.takePendingOrders();Qd(n,x),e.onTick?.(n)}a=p.accAfter};let f,d;try{const _=`let t=${ya(c)};(function loop(){ postMessage(0); setTimeout(loop, t); })();`;d=new Worker(URL.createObjectURL(new Blob([_],{type:"application/javascript"}))),d.onmessage=u,d.onerror=()=>{d?.terminate(),d=void 0,f===void 0&&r&&(f=setInterval(u,ya(c)))}}catch{f=setInterval(u,ya(c))}let m=-1e3;const g=()=>{if(r){if(e.isPaused&&(e.isPaused()||performance.now()-m<24)){s=requestAnimationFrame(g);return}if(m=performance.now(),t){const _=tf(n);e.render(n);const h=tf(n);if(_!==h)throw r=!1,f!==void 0&&clearInterval(f),d?.terminate(),new Error(`SIM ISOLATION VIOLATION: render() mutated the world (hash ${mf(_)} -> ${mf(h)}). The render layer must be read-only over the sim.`)}else e.render(n);s=requestAnimationFrame(g)}};return s=requestAnimationFrame(g),{stop(){r=!1,f!==void 0&&clearInterval(f),d?.terminate(),cancelAnimationFrame(s)},get running(){return r}}}function mf(n){return"0x"+(n>>>0).toString(16).padStart(8,"0")}const Fe=n=>document.getElementById(n),mi=n=>Fe(n),Tt=(n,e=!0)=>{Fe(n).hidden=!e},it=(n,e)=>{mi(n).onclick=e},Nr=n=>Fe(n).getAttribute("aria-pressed")==="true",Sa=(n,e)=>Fe(n).setAttribute("aria-pressed",String(e)),Ma=()=>new Promise(n=>requestAnimationFrame(()=>n())),En={NACNST:"建造中心",SMCV:"基地车",NAPOWR:"发电站",NAREFN:"矿石精炼厂",NAHAND:"步兵营",NAWEAP:"战车工厂",NARADR:"雷达站",NALASR:"防御炮塔",E2:"步枪兵",HTNK:"重型坦克",HARV:"采矿车"},gf={NAPOWR:"提供 160 电力，解锁精炼厂、炮塔与兵营。",NAREFN:"随厂配发一辆采矿车，自动采矿并运回资金。",NAHAND:"训练步枪兵，守住基地和矿区。",NAWEAP:"生产重型坦克和额外采矿车。",NARADR:"接通小地图，轻点雷达可移动镜头。",NALASR:"自动向射程内的敌军射击。",E2:"低成本守备步兵，可连续点按排队。",HTNK:"集结后从侧面推进，适合攻击建筑和车辆。",HARV:"采集矿石，运回精炼厂换取资金。"},yi=[["provinggrounds","前沿靶场","双方距离较近，先在矿区布防，挡住第一波进攻。"],["plains","北境平原","开阔地带适合装甲部队展开。侦察敌方矿区，切断补给。"],["straits","双岸海峡","水域阻挡行军，集结部队争夺陆路通道。"]],so=new URLSearchParams(location.search);let Qi=Math.max(0,yi.findIndex(n=>n[0]===so.get("map"))),ro=["easy","normal","hard"].includes(so.get("ai"))?so.get("ai"):"normal",gs=2,Zc=!1,oo=!1,Or=!0,zn,wh=0;function sn(n,e=2300){Tt("toast"),Fe("toast").textContent=n,wh=performance.now()+e}const SA={build:"M4 20V8l6 4V8l6 4V4h4v16ZM8 16h1m3 0h1m3 0h1",all:"M2 20v-2q0-5 6-5t6 5v2M8 4a3.3 3.3 0 1 1-.01 0M15 5a3 3 0 1 1 0 6M16 14q6 0 6 5v1",box:"M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M10 10h4v4h-4Z",attack:"M4 4l16 16m-3 0 3-3M4 20 20 4l-1 5m1-5-5 1M4 17l3 3M5 9 4 4l5 1",stop:"M5 5h14v14H5z",teams:"M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4",homebase:"M3 11l9-8 9 8M6 10v10h12V10m-8 10v-6h4v6"};for(const[n,e]of Object.entries(SA))mi(n).innerHTML='<svg width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="'+e+'"/></svg><span>'+mi(n).textContent+"</span>";function ao(n){oo=n,Zc&&zn?.active(Or&&!n),Tt("modal",n)}function Is(n,e){ao(!0),Fe("panel").innerHTML="<h2>"+n+"</h2>"+e+'<button class="accent" id="back">'+(Zc?"继续对战":"返回大厅")+"</button>",Fe("panel").scrollTop=0,it("back",()=>ao(!1))}function Jc(){Is("操作手册",`
  <h3>01　展开基地</h3><p>红方是你，蓝方是电脑。点「展开基地」或选中基地车按 D。建发电站、精炼厂和兵营，精炼厂会派矿车自动采矿。</p>
  <h3>02　生产与放置</h3><p>在「生产」面板点建筑，进度完成后点「放置」，选基地附近的绿色位置，再确认。长按卡片或用右键撤销一项。电力不足会拖慢生产，雷达也会停机。</p>
  <h3>03　控制部队</h3><p>手机单指拖地图，双指缩放。点单位再点地面移动或点目标攻击。点「框选」再拖动。电脑左键框选，右键下令，滚轮缩放，方向键移动视角。</p>
  <h3>04　结束对战</h3><p>打开雷达后可点小地图定位。「全军」选中全部作战单位。「进攻」后指定行进目标，沿途遇敌会交火。向战场下方推进，摧毁蓝方基地，清除残余部队。</p>
 `)}function es(){Is("战局暂停",`<p>${yi[Qi][1]}　·　${Fe("timer").textContent}</p>
   <div class="pair"><button id="instructions">操作手册</button><button id="voice">声音　${Or?"开":"关"}</button>
   <button id="song">音乐　${zn?.muted?"关":"开"}</button><button id="leave">退出本局</button></div>`),it("instructions",Jc),it("voice",()=>{Or=!Or,es()}),it("song",()=>{zn?.toggleMusicMute(),es()}),it("leave",()=>{Is("结束当前对战？",'<p>退出会丢失本局进度。</p><button id="quit">退出并返回大厅</button>'),it("quit",()=>location.replace(location.pathname))})}function Ea(){Fe("maps").querySelectorAll("button").forEach((n,e)=>n.classList.toggle("active",Qi===e)),Fe("difficulty").querySelectorAll("button").forEach(n=>n.classList.toggle("active",ro===n.value)),Fe("intel").textContent=yi[Qi][2]}function MA(){for(const[n,e]of yi.entries()){const t=document.createElement("button");t.innerHTML='<img alt="" src="./'+e[0]+'.png"><span>'+e[1]+"</span>",t.onclick=()=>{Qi=n,Ea()},Fe("maps").append(t)}Fe("difficulty").querySelectorAll("button").forEach(n=>n.onclick=()=>{ro=n.value,Ea()}),it("guide",Jc),Sa("fog",so.get("fog")==="1");try{Sa("music",localStorage.getItem("vanguard.music.muted")!=="1")}catch{}for(const n of["music","fog"])it(n,()=>Sa(n,!Nr(n)));it("retry",()=>location.reload()),Ea(),it("start",()=>{mi("start").disabled=!0,Tt("load"),Tt("home",!1),history.replaceState(null,"","?map="+yi[Qi][0]+"&ai="+ro+"&fog="+(Nr("fog")?"1":"0")),zn=new nA("."),zn.active(!0),zn.muted===Nr("music")&&zn.toggleMusicMute(),EA(zn).catch(n=>{console.error(n),Fe("status").textContent=/WebGL/i.test(String(n))?"请在支持 WebGL 2 的 Safari 或 Chrome 中打开。":"加载失败，请检查网络或更新浏览器。",Tt("retry")})})}function Mr(n,e){document.querySelector("progress").value=n,Fe("status").textContent=e}async function EA(n){Mr(12,"正在加载战场资源"),await sb();const e=yi[Qi][0];Ib(yi.map(N=>N[0]),e),Mr(45,"正在布置矿区和出生点"),await Ma();const[t,i,s,r]=await Promise.all([mb(e),lb(),fb(),ub()]),o=await Rb(i,t);ab(),Mr(78,"正在部署双方基地车"),await Ma();const{world:a,spawns:c}=Nb(t,i),l=tb({playerIndex:1,seed:Math.floor(Math.random()*1e5)+1,rules:i,aiDb:s,aiProfile:ro}),u=Fe("game"),f=Xx(u,o.renderAssets),d=c[0],m=Nr("fog")?"full":"shroud",g=aT(a,0,m),_=new qb(a,f,u,{isCellExplored:(N,J)=>yo(a,0,N,J)});_.enableTouch(),_.mobileInput=matchMedia("(pointer:coarse)").matches,Tt("hud");function h(){const N=innerWidth,J=innerHeight;u.style.width=N+"px",u.style.height=J+"px",f.resize(N,J),f.setViewInset(Fe("timer").parentElement.offsetHeight,N>=1080?238:0,Fe("dock").offsetHeight,0)}h(),window.addEventListener("resize",h),f.zoom(innerWidth<600?.69:innerHeight<530?.66:.94),f.centerOnCell(d.cellX,d.cellY);for(const N of a.entities.valuesInOrder())N.owner===0&&_.selected.add(N.id);const p=new ET(Fe("mini"),t,f,fh,180,138);p.setFog(g);const y=new no;p.setPingQueue(y);const x=Ob(a),b=new wT(Fe("overlay"),_,u),C=new AT(Fe("overlay"),f,_),w=new DT(Fe("overlay"),f,_),T=new VT(f.effects,f.effectArt,{localPlayer:0,fogEnabled:!0,mode:m}),R=new mA(n,r,0,{localPlayer:0,fogEnabled:!0,mode:m},y),$=new vA(n,r,0),v=r.playlist;v?.length&&n.playPlaylist(v);const M=new jT(Fe("score"),0,n,r);_.matchOverVisible=()=>M.visible();const G={get selected(){return _.renderSelection()},fog:g,localPlayer:0},P=await bA(a,_);let O=-999,B=!1;const F=()=>{const N=performance.now();_.updateCamera(),_.updatePlacement(),T.pump(a,N),$.onFrame(a,_.selected),f.render(x,G),w.update(a),C.update(a),b.update(),p.update(a),N-O>=105&&(P(),O=N),a.game.global.matchOver&&(M.update(a),B=!0,Tt("produce",!1),Tt("shade",!1))};Mr(97,"正在接通指挥频道"),F(),await Ma(),Tt("load",!1),Zc=!0,r.eva.BattleControlOnline&&n.playEva(r.eva.BattleControlOnline);const W=yA(a,{isPaused:()=>oo||document.hidden||B,liveSpeed:()=>gs,takePendingOrders:()=>{const N=_.takePendingOrders();return N.length&&$.onOrders(a,N),[...N,...l.onTick(a)]},onTick:()=>{M.fold(a),R.pump(a,performance.now())},render:F},!1,3);document.addEventListener("visibilitychange",()=>{document.hidden&&!oo&&!B&&es()}),u.addEventListener("webglcontextlost",N=>{N.preventDefault(),Is("显卡连接已中断",'<p>请等待恢复。若画面持续黑屏，请重新加载。</p><button id="restart">重新加载</button>'),it("restart",()=>location.reload())}),u.addEventListener("webglcontextrestored",es),window.addEventListener("pagehide",N=>{N.persisted||W.stop()}),location.hostname==="127.0.0.1"&&Object.assign(window,{probe:{world:a,input:_,renderer:f,bot:l}})}async function bA(n,e){const t=n.game.players[0],i=C=>n.types.nameOf(C)??"",s=["NAPOWR","NAREFN","NAHAND","NAWEAP","NARADR","NALASR","E2","HARV","HTNK"],r=Fe("mini").querySelector("canvas"),o=()=>innerWidth<1080;function a(C){Tt("shade",C&&o()),Tt("produce",C||!o())}function c(){e.boxArmed=!1,e.cancelPlacement()}const l=()=>{c(),a(!0)},u=()=>a(!1),f=C=>{u(),e.preview(C),sn("点选基地附近的绿色地块，再确认建造。")},d=new Map;let m="",g=-1,_=0;function h(C,w=bs(n,0)){const T=ss(n.rules,C),R=t.production[T].items,$=R[0],v=$&&i($.typeId)===C?$:void 0,M=n.rules.buildings.get(C)??n.rules.units.get(C),G=M.prerequisites.find(N=>!N.some(J=>w.has(J)))?.[0],P=G?"需"+En[G]:Hs(n,0,T).length?"":T===Oe.Infantry?"需步兵营":T===Oe.Vehicle?"需战车工厂":"需展开基地",O=v?.state===Ct.Ready,B=v?Fb(v.charged,v.ticksRemaining):0,F=R.reduce((N,J)=>N+ +(i(J.typeId)===C),0);let W=P;return $&&n.rules.buildings.has(C)&&(W=v?"建造中":"队列忙"),R.length>=30&&(W="已满"),{kind:T,first:v,n:F,ready:O,pct:B,cost:M.cost,why:O?"":W}}function p(C,w){const T=h(C),R=Fe("description");if(R.textContent=gf[C],w==="cancel"){T.n>0&&(e.cancelProduction(T.kind,C),R.textContent="已撤销一项 · "+En[C]);return}if(T.ready){f(C);return}if(T.why){R.textContent=T.why+" · "+gf[C];return}e.startProduction(C),n.rules.buildings.has(C)&&o()&&(u(),sn(En[C]+"已开工，完成后点「放置」。"))}await Promise.all(s.map(async C=>{const w=document.createElement("button");w.dataset.id=C,w.innerHTML='<img alt=""><b>'+En[C]+"</b><small></small><i></i>",Fe("cards").appendChild(w),w.querySelector("img").src=await zs("cameo/"+C),d.set(C,{button:w,caption:w.querySelector("small"),progress:w.querySelector("i"),last:""});let T=0,R=!1;w.onpointerdown=$=>{$.button===0&&(R=!1,window.clearTimeout(T),T=window.setTimeout(()=>{R=!0,p(C,"cancel")},520))},w.onpointerup=w.onpointercancel=w.onpointerleave=()=>window.clearTimeout(T),w.oncontextmenu=$=>{$.preventDefault(),!R&&$.button===2&&$.pointerType!=="touch"&&p(C,"cancel")},w.onclick=()=>{R||p(C,"buy"),R=!1}})),it("speed",()=>{gs=gs===3?1:gs+1,mi("speed").textContent=gs+"×"}),it("no",()=>e.cancelPlacement()),it("yes",()=>e.confirm()),it("build",l),it("close",u),it("shade",u),e.onFocusTab=l,it("box",()=>{const C=e.boxArmed;c(),e.boxArmed=!C,C||sn("在地图上拖出矩形，松手完成框选。")}),it("homebase",()=>{e.centerOnBase()}),it("all",()=>{c(),e.selectArmy(),sn(e.selected.size?"已选中 "+e.selected.size+" 个作战单位":"先生产步枪兵或重型坦克。")}),it("attack",()=>{if(e.selected.size||e.selectArmy(),!e.selected.size){sn("请先选择作战部队。");return}e.armAdvance(),e.advancing&&sn("点选进攻位置，部队沿途自动迎战。")}),it("stop",()=>{c(),e.halt(),sn("已取消当前命令")}),it("pause",()=>{u(),es()}),it("issue",()=>{m?f(m):g>=0?(e.selected.clear(),e.selected.add(g),e.deploySelected()):l()}),it("teams",()=>{const C=()=>[1,2,3].map(T=>{const R=e.groups[T].filter($=>n.entities.get($)).length;return'<div class="squad"><span>第 '+T+" 队 · "+R+'</span><button id="set'+T+'">编入</button><button id="get'+T+'" '+(R?"":"disabled")+">召回</button></div>"}).join("");function w(T){Is("快速编队","<p>"+T+"</p>"+C());for(const R of[1,2,3])it("set"+R,()=>{if(!e.selected.size)return w("请先选择部队。");e.assignGroup(R),w("已编入第 "+R+" 队。")}),it("get"+R,()=>{e.selectGroup(R,1e3),e.selectGroup(R,1050),ao(!1)})}w("已选中 "+e.selected.size+" 个目标。召回时镜头会跟随编队。")});let y=0;const x=new Set;function b(){const C=t.power,w=bs(n,0),T=n.players[0].credits;Fe("cash").textContent="$ "+T.toLocaleString("en-US"),Fe("power").textContent="ϟ "+C.drained+" / "+C.produced,Fe("power").classList.toggle("warning",C.isLowPower),Fe("timer").textContent=Mh(n.tick);const R=r.classList.contains("offline")?"建雷达站解锁":r.classList.contains("unpowered")?"电力不足":"";Fe("radar").textContent=R,Tt("radar",!!R),g=-1,_=0;let $="",v="",M=0;for(const ne of n.entities.valuesInOrder()){if(ne.owner!==0)continue;x.add(ne.id);const ye=i(ne.typeId);ye==="SMCV"&&(g=ne.id),(ye==="HTNK"||ye==="E2")&&_++,ye==="HARV"&&M++,e.selected.has(ne.id)&&!$&&($=ye,v=ne.hp+" HP")}const G=n.events,P=_h(n),O=Gb(G.slice(vh(y,G.length,P)),0,5,x);y=P+G.length;for(const ne of O)ne.kind==="BuildingDestroyed"&&sn("我方建筑被摧毁！"),ne.kind==="UnitKilled"&&sn("我方部队遭受损失"),ne.kind==="ProductionPaused"&&sn("资金不足，生产暂停"),ne.kind.includes("Rejected")&&sn("指令未执行，请调整位置或检查生产条件");let B="",F=0;m="";for(const ne of s){const ye=h(ne,w),Le=d.get(ne);!m&&ye.ready&&(m=ne),!B&&ye.first&&!ye.ready&&(B=ne,F=ye.pct);const Y=ye.ready?"放置":ye.first?ye.pct+"%"+(ye.n>1?" ×"+ye.n:""):ye.n?"排队 ×"+ye.n:ye.why||"$ "+ye.cost;Y!==Le.last&&(Le.last=Y,Le.caption.textContent=Y,Le.button.classList.toggle("locked",!!ye.why&&!ye.first),Le.button.classList.toggle("ready",ye.ready),Le.progress.style.width=ye.pct+"%"),Le.button.disabled=!!e.placement}const W=e.selected.size>1?"已选 "+e.selected.size+" 个单位":$?En[$]+" · "+v:"部队 "+_+"　矿车 "+M;Fe("info").textContent=e.boxArmed?"拖动框选部队":e.advancing?"点选进攻地点":W,Fe("box").classList.toggle("lit",e.boxArmed),Fe("attack").classList.toggle("lit",e.advancing);let N=g>=0?"展开基地车，开始建设":w.has("NAPOWR")?w.has("NAREFN")?w.has("NAHAND")?w.has("NAWEAP")?"向地图下方进攻蓝方基地":"建战车工厂，生产坦克":"建兵营，训练步兵":"建造精炼厂开始采矿":"建造发电站";C.isLowPower&&(N="电力不足，请补建发电站"),g<0&&!w.has("NACNST")&&(N="建造中心失守，利用剩余兵力反击"),m&&(N=En[m]+"已就绪"),Fe("brief").textContent=N,performance.now()>wh&&Tt("toast",!1);const J=e.placement;Tt("placing",!!J),Tt("bars",!J),Tt("info",!J),Tt("issue",!J&&!!(m||g>=0||B));const se=mi("issue");se.disabled=!!B&&!m&&g<0,se.textContent=m?"放置"+En[m]:g>=0?"展开基地":B?En[B]+" "+F+"%":"",se.style.setProperty("--pct",se.disabled?F+"%":"0%"),J&&(mi("yes").disabled=!J.ok,Fe("placing").querySelector("div").textContent=J.ok?En[J.typeName]+" · 可建造":"请靠近基地，避开障碍")}return u(),window.addEventListener("resize",u),window.addEventListener("keydown",C=>{if(!(C.repeat||n.game.global.matchOver)){if(oo){C.key==="Escape"&&ao(!1),C.stopImmediatePropagation();return}C.key==="Escape"&&!e.placement&&!e.advancing?o()&&!Fe("produce").hidden?u():e.boxArmed?c():es():C.key==="?"&&(Jc(),C.stopImmediatePropagation())}},!0),b}MA();
