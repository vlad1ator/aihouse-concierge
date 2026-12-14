clear
echo "== Vercel Board: the task =="
node -e 'const r=require("./results/msg_0435c211-ecc9-48e1-a9de-b445d58a6eb8_1.json");console.log("Task:",r.task_id);console.log("Request:",r.request);r.steps.forEach(s=>console.log(s.at,"→",s.agent,s.error?"ERROR":""))'
read -p $'\n[Enter] next'
clear
echo "== Factory custom droids =="
ls .factory/droids && head -15 .factory/droids/checker.md
read -p $'\n[Enter] next'
clear
echo "== Live run: checker caught an invented fact =="
node -e 'const r=require("./results/msg_0435c211-ecc9-48e1-a9de-b445d58a6eb8_1.json");const c=r.steps.find(s=>s.agent==="checker");console.log(c.output.result);console.log(JSON.stringify(c.output.checks.filter(x=>!x.ok),null,2))'
