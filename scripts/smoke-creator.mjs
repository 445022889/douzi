import { queueCreationTasks, clearCreationTasks } from '../lib/creator.js';

clearCreationTasks({ statuses: ['queued', 'failed', 'submitted'] });
const promptText = Array.from({ length: 8 }, (_, i) => `测试任务 ${i + 1}`).join('\n');
const result = queueCreationTasks(promptText);
console.log(JSON.stringify({
  created: result.created,
  distribution: result.distribution.distribution,
  firstTask: result.tasks[0],
  lastTask: result.tasks[result.tasks.length - 1],
}, null, 2));
