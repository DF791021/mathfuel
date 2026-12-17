// Original, deterministic practice: grades 2–5, organized in prerequisite order.
// This is a focused pilot progression, not a complete standards-alignment claim.
export const stages = [
  [2, "g2-number", "Place value & operations", "🏗️", [
    ["g2-three-digit", "Build three-digit numbers", "hundreds-tens-ones", i => {
      const h = 1 + i % 6, t = (3 * i + 2) % 10, o = (7 * i + 1) % 10;
      return [`What number has ${h} hundreds, ${t} tens, and ${o} ones?`, h*100+t*10+o, "Write the hundreds, tens and ones separately.", `${100*h} + ${10*t} + ${o} = ${h*100+t*10+o}.`];
    }],
    ["g2-regroup-add", "Add with regrouping", "g2-three-digit", i => {
      const a = 16+i*10+i%4, b = 15+i%5;
      return [`${a} + ${b} = ?`, a+b, "Add the ones first; trade ten ones for one ten.", `Combining both numbers gives ${a+b}.`];
    }],
    ["g2-regroup-subtract", "Subtract with regrouping", "g2-regroup-add", i => {
      const a = 70+i*10, b = 13+i*2;
      return [`${a} − ${b} = ?`, a-b, "Trade a ten for ten ones, then subtract.", `${a} − ${b} = ${a-b}.`];
    }],
  ]],
  [2, "g2-measurement", "Measurement & equal groups", "📏", [
    ["g2-length", "Compare lengths", "g2-regroup-subtract", i => {
      const a=32+i*3,b=14+i;
      return [`A bridge model is ${a} cm long and a ramp is ${b} cm long. How many centimeters longer is the bridge?`,a-b,"Find the difference between the lengths.",`${a} − ${b} = ${a-b} cm.`];
    }],
    ["g2-equal-groups", "Add equal groups", "g2-regroup-add", i=>{
      const n=2+i%4,k=2+Math.floor(i/4)*2;
      return [`There are ${n} trays with ${k} blocks each. How many blocks altogether?`, n*k, "Add the same number once for each tray.", `${n} groups of ${k} make ${n*k}.`];
    }],
  ]],
  [3, "g3-operations", "Multiplication & division", "✖️", [
    ["g3-multiply", "Multiply equal groups", "g2-equal-groups", i=>{
      const a=3+i%5,b=4+Math.floor(i/5)*3; return [`${a} × ${b} = ?`,a*b,"Imagine rows of equal size.",`${a} groups of ${b} make ${a*b}.`];
    }],
    ["g3-divide", "Divide into equal groups", "g3-multiply", i=>{
      const a=3+i%5,b=2+Math.floor(i/5)*4; return [`${a*b} ÷ ${a} = ?`,b,"Find the number that multiplies by the divisor to make the total.",`${a} × ${b} = ${a*b}, so the answer is ${b}.`];
    }],
    ["g3-two-step", "Solve two-step stories", "g3-divide", i=>{
      const a=3+i%5,b=5+Math.floor(i/5)*2,c=2+i%3; return [`A robot packs ${a} boxes with ${b} parts each, then uses ${c} parts. How many remain?`,a*b-c,"Multiply first, then subtract the used parts.",`${a} × ${b} − ${c} = ${a*b-c}.`];
    }],
  ]],
  [3, "g3-fractions-geometry", "Fractions, area & perimeter", "📐", [
    ["g3-fraction-parts", "Understand equal fraction parts", "g3-divide", i=>{
      const d=2+i%5,m=3+Math.floor(i/5)*2; return [`A ribbon is ${d*m} cm long. What is the length in cm of one of its ${d} equal parts?`,m,"Divide the whole length by the number of equal parts.",`${d*m} ÷ ${d} = ${m} cm.`];
    }],
    ["g3-area", "Find rectangular area", "g3-multiply", i=>{
      const a=4+i%5,b=3+Math.floor(i/5)*3;return [`A garden is ${a} m long and ${b} m wide. What is its area in square meters?`,a*b,"Count the square units in each row and multiply by the rows.",`${a} × ${b} = ${a*b} square meters.`];
    }],
    ["g3-perimeter", "Find rectangular perimeter", "g3-area", i=>{
      const a=5+i%5,b=2+Math.floor(i/5)*3;return [`A rectangle has length ${a} m and width ${b} m. What is its perimeter in meters?`,2*(a+b),"Add all four side lengths, not the area.",`2 × (${a} + ${b}) = ${2*(a+b)} m.`];
    }],
  ]],
  [4, "g4-number", "Multi-digit arithmetic", "🔢", [
    ["g4-multi-multiply", "Multiply multi-digit numbers", "g3-multiply", i=>{
      const a=24+i*7,b=3+i%6;return [`${a} × ${b} = ?`,a*b,"Break the larger factor into tens and ones, then multiply each part.",`${a} × ${b} = ${a*b}.`];
    }],
    ["g4-multi-divide", "Divide larger numbers", "g4-multi-multiply", i=>{
      const a=31+i*8,b=2+i%6;return [`${a*b} ÷ ${b} = ?`,a,"Use place value and check by multiplying your quotient.",`${b} × ${a} = ${a*b}.`];
    }],
    ["g4-round", "Round to the nearest hundred", "g2-three-digit", i=>{
      const a=134+i*73;return [`Round ${a} to the nearest hundred.`,Math.round(a/100)*100,"Check the tens digit: five or more rounds up.",`The closest hundred is ${Math.round(a/100)*100}.`];
    }],
  ]],
  [4, "g4-fractions", "Equivalent fractions & decimals", "🍕", [
    ["g4-equivalent", "Build equivalent fractions", "g3-fraction-parts", i=>{
      const n=1+i%4,d=n+2,k=2+Math.floor(i/4);return [`${n}/${d} = ?/${d*k}. What is the missing numerator?`,n*k,"Multiply numerator and denominator by the same number.",`${n} × ${k} = ${n*k}.`];
    }],
    ["g4-like-denominator", "Add fractions with like denominators", "g4-equivalent", i=>{
      const d=15+i%3,a=2+i%4,b=1+Math.floor(i/4);return [`${a}/${d} + ${b}/${d} = ?/${d}. What is the missing numerator?`,a+b,"Keep the denominator and add the numerators.",`${a} + ${b} = ${a+b}.`];
    }],
    ["g4-tenths", "Connect tenths and hundredths", "g4-equivalent", i=>{
      const a=1+i;return [`${a}/10 = ?/100. What is the missing numerator?`,a*10,"Each tenth is ten hundredths.",`${a} × 10 = ${a*10}.`];
    }],
  ]],
  [5, "g5-fraction-decimal", "Fraction & decimal operations", "🧮", [
    ["g5-unlike-fractions", "Add fractions with unlike denominators", "g4-like-denominator", i=>{
      const d=3+i%4,a=1+i%2,b=1+Math.floor(i/4);return [`${a}/${d} + ${b}/${d*2} = ?/${d*2}. What is the missing numerator?`,a*2+b,"Rewrite the first fraction using twice the numerator and denominator.",`${a*2} + ${b} = ${a*2+b}.`];
    }],
    ["g5-fraction-of", "Find a fraction of a quantity", "g5-unlike-fractions", i=>{
      const d=3+i%4,n=2,m=4+i;return [`What is ${n}/${d} of ${d*m}?`,n*m,"Divide by the denominator first, then multiply by the numerator.",`${d*m} ÷ ${d} × ${n} = ${n*m}.`];
    }],
    ["g5-decimal-add", "Add decimal numbers", "g4-tenths", i=>{
      const a=125+i*13,b=27+i*5;return [`Add ${(a/100).toFixed(2)} + ${(b/100).toFixed(2)}.`,(a+b)/100,"Line up decimal points, then add hundredths, tenths and ones.",`The sum is ${((a+b)/100).toFixed(2)}.`];
    }],
    ["g5-decimal-multiply", "Multiply decimals by whole numbers", "g5-decimal-add", i=>{
      const a=12+i*7,b=2+i%5;return [`${(a/10).toFixed(1)} × ${b} = ?`,a*b/10,"Multiply the number of tenths, then express the answer in decimal form.",`${a} × ${b} tenths = ${(a*b/10).toFixed(1)}.`];
    }],
  ]],
  [5, "g5-volume", "Volume & applied reasoning", "📦", [
    ["g5-volume", "Find rectangular prism volume", "g3-area", i=>{
      const a=3+i%5,b=4+Math.floor(i/5),c=2+i%3;return [`A storage box is ${a} cm long, ${b} cm wide and ${c} cm tall. What is its volume in cubic centimeters?`,a*b*c,"Find the area of the base, then multiply by the height.",`${a} × ${b} × ${c} = ${a*b*c} cubic centimeters.`];
    }],
    ["g5-coordinate", "Read horizontal coordinate distances", "g3-perimeter", i=>{
      const a=1+i%5,b=a+3+Math.floor(i/5),y=2+i;return [`Points A (${a}, ${y}) and B (${b}, ${y}) lie on the same horizontal line. How many units apart are they?`,b-a,"Subtract the smaller x-coordinate from the larger one.",`${b} − ${a} = ${b-a} units.`];
    }],
  ]],
];
export function buildProgression() {
  const domains=[], skills=[], problems={};
  for (const [grade, slug, name, icon, entries] of stages) {
    domains.push({name,slug,icon,gradeLevel:grade,displayOrder:domains.filter(d=>d.gradeLevel===grade).length+1,description:name});
    entries.forEach(([id,title,prerequisite,generate], index)=>{
      skills.push({domain:slug,name:title,slug:id,gradeLevel:grade,displayOrder:index+1,description:title,prerequisite});
      problems[id]=Array.from({length:10},(_,i)=>{
        const [questionText,answer,hint,explanation]=generate(i);
        return {problemType:"numeric_input",answerType:"number",questionText,correctAnswer:String(answer),choices:null,explanation,hintSteps:JSON.stringify([hint,explanation]),difficulty:1+Math.floor(i/2),tags:`grade-${grade},${id}`};
      });
    });
  }
  return {domains,skills,problems};
}
