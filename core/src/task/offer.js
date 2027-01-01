const text = (description) => ({ type: 'string', description })
const define = (name, description, properties) => ({ name, description, inputSchema: { type: 'object', properties, required: Object.keys(properties) } })

/** 聊天时她多出来的三样：接下一件事、看办到哪了、不办了 */
export const chatTools = [
  define('start_task', '对方交代你去办一件要好几步才能办完的事时，用它接下来：你会在后台办，不耽误聊天，办完主动告诉对方。例如“把下周的会理一理，写篇笔记”“找到那份方案，总结成三点记下来”。对方说了“慢慢办”“后台弄”“你先弄着”，不管几步都用它，别自己当场办。没这么说、一两步能办完的就直接办；闲聊和只是问问题别用它。', {
    title: text('是什么事，一句话，不超过 20 字'),
    brief: text('要办成什么样。办的时候看不到你们的聊天，只看得到这里写的，所以把对方的要求、刚才聊到的相关信息、最后要留下什么都写清楚；对方没说的别自己加'),
  }),
  define('check_tasks', '看交代过的事办到哪了、办的结果是什么。对方问起时用', {}),
  define('stop_task', '对方说不用办了，就停掉一件还没办完的', { id: text('check_tasks 里的编号') }),
]
export const isChatTool = (name) => chatTools.some((tool) => tool.name === name)

/** 在后台能用的自带工具。打开应用、网页、调音量这些，人不在跟前时做了没意义，还会打扰，不给 */
const OWN = ['read_calendar', 'get_weather', 'work_log', 'find_files', 'read_file', 'read_skill', 'list_timers', 'list_shortcuts', 'add_note', 'add_todo', 'set_timer', 'remember', 'follow_up', 'run_shortcut']
/** 外接的（名字里带 `__`）都能用，该问的照样会问 */
export const isOffered = (name) => OWN.includes(name) || name.includes('__')
/** 定时的事只能用定的时候列好的那几样 */
export const isUsable = (name, { uses }) => isOffered(name) && (uses === null || uses.includes(name))
