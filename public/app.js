let calendar;
let currentSchoolLevel = 'high';
let currentGrade = null;
let userRole = 'student'; 
let courseDataGlobal = null;

function debounce(func, timeout = 500) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      func.apply(this, args);
    }, timeout);
  };
}

function showSaveStatus(elementId) {
  const el = document.getElementById(elementId);
  if (el) {
    el.style.opacity = '1';
    setTimeout(() => {
      el.style.opacity = '0';
    }, 2000);
  }
}

// 📌 교시 문자열 파싱 함수
function parsePeriods(periodStr) {
  if (!periodStr) return [];
  const result = [];
  const daysMap = { '월': 'Mon', '화': 'Tue', '수': 'Wed', '목': 'Thu', '금': 'Fri' };
  
  if (periodStr.includes('교시')) {
    const parts = periodStr.split(',');
    parts.forEach(part => {
      const dayMatch = part.match(/[월화수목금]/);
      const blockMatch = part.match(/\d+/);
      if (dayMatch && blockMatch) {
        result.push({ day: daysMap[dayMatch[0]], block: blockMatch[0] });
      }
    });
  } else {
    const dayMatch = periodStr.match(/[월화수목금]+/g);
    const blockMatch = periodStr.match(/\d+/g);
    
    if (dayMatch && blockMatch) {
      const days = dayMatch[0].split('').map(d => daysMap[d]);
      const blocks = blockMatch[0].split('');
      
      days.forEach(d => {
        blocks.forEach(b => {
          if(d && b) result.push({ day: d, block: b });
        });
      });
    }
  }
  return result;
}

document.addEventListener('DOMContentLoaded', function () {
  const auth = firebase.auth();
  const db = firebase.database();

  const styleBlock = document.createElement('style');
  styleBlock.innerHTML = `
    body, html { max-width: 100vw; overflow-x: hidden; }
    #full-timetable-view { width: 100%; overflow-x: hidden !important; }
    #full-timetable-view .overflow-x-auto { overflow-x: hidden !important; }
    #full-timetable-view table {
      table-layout: fixed !important;
      width: 100% !important;
      min-width: 100% !important;
    }
    #full-timetable-view th, #full-timetable-view td {
      padding: 2px !important;
      font-size: 0.6rem !important; 
      word-break: break-all !important;
      white-space: normal !important;
      overflow: hidden !important;
      text-align: center;
    }
    #full-timetable-view td[contenteditable] { min-height: 40px; }

    #course-list-container {
      max-height: 45vh;
      overflow-y: auto !important;
      padding-right: 5px;
    }
    #course-list-container::-webkit-scrollbar { width: 6px; }
    #course-list-container::-webkit-scrollbar-thumb { background-color: #cbd5e1; border-radius: 10px; }

    .fc { width: 100% !important; max-width: 100% !important; }
    .fc .fc-multimonth-month { min-width: 220px !important; }
    .fc-view-harness { max-width: 100% !important; }
    .fc-view table, .fc-scrollgrid, .fc-daygrid-body { width: 100% !important; max-width: 100% !important; }

    .fc-event, .fc-daygrid-event {
      border: none !important;
      border-radius: 3px !important;
      margin-bottom: 2px !important;
      font-family: 'Segoe UI', sans-serif !important;
      box-shadow: 0 1px 2px rgba(0,0,0,0.05) !important;
      font-size: 0.65rem !important; 
    }
    .fc-event-main {
      padding: 1px 3px !important; 
      color: inherit !important;
      white-space: nowrap !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
    }
    .fc-event:not(.fc-event-start) { margin-left: -1px !important; border-top-left-radius: 0 !important; border-bottom-left-radius: 0 !important; }
    .fc-event:not(.fc-event-end) { margin-right: -1px !important; border-top-right-radius: 0 !important; border-bottom-right-radius: 0 !important; }

    .fc-popover {
      z-index: 9999 !important;
      border-radius: 8px !important;
      border: 1px solid #e5e7eb !important;
      box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1) !important;
    }

    .teacher-student-card:hover {
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(79, 70, 229, 0.15);
      border-color: #818cf8;
    }
  `;
  document.head.appendChild(styleBlock);

  const calendarEl = document.getElementById('calendar');
  const btnLogin = document.getElementById('btn-login');
  const btnLogout = document.getElementById('btn-logout');
  const CURRENT_YEAR = 2026;

  function fillTimeSelectors() {
    const ampm = document.getElementById('event-ampm');
    const hour = document.getElementById('event-hour');
    const minute = document.getElementById('event-minute');
    if (ampm && ampm.options.length === 0) {
      ['AM', 'PM'].forEach(v => { const opt = document.createElement('option'); opt.value = v; opt.textContent = v === 'AM' ? '오전' : '오후'; ampm.appendChild(opt); });
    }
    if (hour && hour.options.length === 0) {
      for (let i = 1; i <= 12; i++) { const opt = document.createElement('option'); opt.value = String(i); opt.textContent = String(i); hour.appendChild(opt); }
    }
    if (minute && minute.options.length === 0) {
      ['00', '10', '20', '30', '40', '50'].forEach(m => { const opt = document.createElement('option'); opt.value = m; opt.textContent = m; minute.appendChild(opt); });
    }
    if (ampm) ampm.value = 'AM';
    if (hour) hour.value = '9';
    if (minute) minute.value = '00';
  }

  function buildTimeString() {
    const ampm = document.getElementById('event-ampm')?.value;
    const hourValue = document.getElementById('event-hour')?.value;
    const minuteValue = document.getElementById('event-minute')?.value;
    if (ampm && hourValue && minuteValue) {
      const hour12 = parseInt(hourValue, 10);
      let hour24 = hour12 % 12;
      if (ampm === 'PM') hour24 += 12;
      return `${String(hour24).padStart(2, '0')}:${minuteValue}`;
    }
    return '';
  }

  function fetchAndParseEvents() {
    return db.ref('academic_calendar').once('value')
      .then(snap => {
        const data = snap.val();
        if (!data) return [];
        const parsedEvents = [];
        const dataArray = Array.isArray(data) ? data : Object.values(data);
        
        dataArray.forEach(item => {
          if (!item || !item.month || !item.events) return;
          const monthNum = parseInt(String(item.month).match(/\d+/)[0], 10);
          const monthStr = String(monthNum).padStart(2, '0');
          const eventsList = Array.isArray(item.events) ? item.events : Object.values(item.events);
          
          eventsList.forEach(evtStr => {
            if (typeof evtStr !== 'string') return;
            const parts = evtStr.split(':');
            if (parts.length < 2) return;
            const datePart = parts[0].trim();
            const titlePart = parts.slice(1).join(':').trim();
            if (!titlePart) return;
            
            if (userRole === 'student') {
              const isMiddleOnly = /중학교|중등/.test(titlePart);
              const isHighOnly = /고등학교|고등/.test(titlePart);
              if (currentSchoolLevel === 'middle' && isHighOnly && !isMiddleOnly) return;
              if (currentSchoolLevel === 'high' && isMiddleOnly && !isHighOnly) return;

              if (currentGrade) {
                const gradeMatches = titlePart.match(/(\d+)(?:,\s*\d+)*\s*학년/);
                if (gradeMatches) {
                  const mentionedGrades = gradeMatches[0].match(/\d+/g); 
                  if (mentionedGrades && !mentionedGrades.includes(String(currentGrade))) {
                    return; 
                  }
                }
              }
            }

            const daysMatch = datePart.match(/\d+/g);
            
            // ✨ [핵심 해결 1] 다중 일정을 통째로 묶지 않고 '하루짜리 일정 여러 개'로 강제 분리!
            // 이렇게 하면 가운뎃날에 겹쳐도 양옆의 날짜는 절대 숨겨지지 않고 무조건 표시됨.
            if (daysMatch && daysMatch.length >= 2) {
              const startDayNum = parseInt(daysMatch[0], 10);
              const endDayNum = parseInt(daysMatch[1], 10);
              
              if (startDayNum <= endDayNum) {
                for (let d = startDayNum; d <= endDayNum; d++) {
                  const dateStr = `${CURRENT_YEAR}-${monthStr}-${String(d).padStart(2, '0')}`;
                  parsedEvents.push({ title: titlePart, start: dateStr, allDay: true, rawDate: new Date(`${dateStr}T00:00:00`) });
                }
              }
            } else if (daysMatch && daysMatch.length === 1) {
              const dateStr = `${CURRENT_YEAR}-${monthStr}-${daysMatch[0].padStart(2, '0')}`;
              parsedEvents.push({ title: titlePart, start: dateStr, allDay: true, rawDate: new Date(`${dateStr}T00:00:00`) });
            }
          });
        });
        return parsedEvents;
      }).catch(() => []);
  }

  if (calendarEl) {
    calendar = new FullCalendar.Calendar(calendarEl, {
      initialView: 'multiMonthYear',
      locale: 'ko',
      height: '100%',
      eventDisplay: 'block',
      
      // ✨ [핵심 해결 2] 허용칸을 딱 '1칸'으로 고정. 
      // 1개면 보여주고, 2개 이상 겹치면 다 가리고 정확히 '+2more' 텍스트로 대체하게 함.
      dayMaxEvents: 1, 
      views: {
        multiMonthYear: {
          multiMonthMaxEvents: 1 
        }
      },

      // ✨ [핵심 해결 3] 요청하신 +2more, +3more 텍스트로 직관적으로 교체.
      moreLinkContent: function(arg) {
        return { html: `<div class="text-indigo-600 font-bold text-xs cursor-pointer tracking-tight mt-0.5 text-center">+${arg.num}more</div>` };
      },

      displayEventTime: true,
      dayCellContent: e => ({ html: e.dayNumberText.replace('일', '') }),
      customButtons: {
        fullTimetable: { text: '시간표', click: openFullTimetableView },
        addEvent: { text: '개인 일정 추가', click: () => {
          if (!auth.currentUser) return alert('로그인 후 이용 가능합니다.');
          document.getElementById('event-date').value = new Date().toISOString().split('T')[0];
          document.getElementById('event-title').value = '';
          fillTimeSelectors();
          document.getElementById('event-modal').classList.remove('hidden');
        }}
      },
      headerToolbar: { left: 'prev,next', center: 'title', right: 'addEvent fullTimetable' },
      
      eventDidMount: function(info) {
        const timeText = info.timeText ? `[${info.timeText}] ` : '';
        info.el.setAttribute('title', timeText + info.event.title);
      },

      eventClick: function (info) {
        if (!info.event.extendedProps.isPersonal) return;
        if (!confirm('이 개인 일정을 삭제하시겠습니까?')) return;
        db.ref(`users/${auth.currentUser.uid}/events/${info.event.id}`).remove().then(() => calendar.refetchEvents());
      },

      events: async function (info, successCallback) {
        const academicEvents = await fetchAndParseEvents();
        const formattedAcademic = academicEvents.map(ev => {
          let bgColor = '#e0f2fe', bdColor = '#0284c7', txtColor = '#0369a1';
          if (/고사|시험|평가|모의/i.test(ev.title)) { bgColor = '#fee2e2'; bdColor = '#dc2626'; txtColor = '#991b1b'; }
          else if (/방학|휴일|휴업/i.test(ev.title)) { bgColor = '#fef3c7'; bdColor = '#d97706'; txtColor = '#92400e'; }
          return { ...ev, backgroundColor: bgColor, borderColor: bdColor, textColor: txtColor };
        });

        if (!auth.currentUser) return successCallback(formattedAcademic);

        const personalSnap = await db.ref(`users/${auth.currentUser.uid}/events`).once('value');
        const personalEvents = [];
        personalSnap.forEach(child => {
          const evt = child.val();
          personalEvents.push({
            id: child.key,
            title: evt.title,
            start: evt.time ? `${evt.date}T${evt.time}:00` : evt.date,
            backgroundColor: '#ffedd5', borderColor: '#fdba74', textColor: '#9a3412',
            extendedProps: { isPersonal: true }
          });
        });

        const todoSnap = await db.ref(`users/${auth.currentUser.uid}/todos`).once('value');
        const todoEvents = [];
        todoSnap.forEach(child => {
          const todo = child.val();
          if (todo.date) {
            todoEvents.push({
              id: 'todo-' + child.key,
              title: todo.text, 
              start: todo.date,
              allDay: true,
              backgroundColor: todo.completed ? '#f3f4f6' : '#ecfdf5',
              borderColor: todo.completed ? '#d1d5db' : '#10b981',
              textColor: todo.completed ? '#9ca3af' : '#065f46',
              extendedProps: { isTodo: true }
            });
          }
        });

        successCallback([...formattedAcademic, ...personalEvents, ...todoEvents]);
      }
    });
  }

  function setupTodos(uid) {
    const input = document.getElementById('todo-input');
    const dateInput = document.getElementById('todo-date');
    const btn = document.getElementById('btn-add-todo');
    const list = document.getElementById('todo-list');
    const ref = db.ref(`users/${uid}/todos`);
    
    if (dateInput && !dateInput.value) dateInput.value = new Date().toISOString().split('T')[0];

    btn.onclick = () => {
      if (input.value.trim()) {
        ref.push({ text: input.value, date: dateInput.value, completed: false, time: firebase.database.ServerValue.TIMESTAMP });
        input.value = '';
        if (calendar) calendar.refetchEvents();
      }
    };

    ref.on('value', snapshot => {
      list.innerHTML = '';
      const todos = [];
      snapshot.forEach(child => {
        todos.push({ key: child.key, ...child.val() });
      });

      // Study Plan 날짜 순 정렬 (오름차순 차례대로 출력 유지)
      todos.sort((a, b) => {
        const dateA = a.date || '';
        const dateB = b.date || '';
        if (dateA < dateB) return -1;
        if (dateA > dateB) return 1;
        return (a.time || 0) - (b.time || 0);
      });

      todos.forEach(todo => {
        const li = document.createElement('li');
        
        li.className = `todo-item flex items-start justify-between bg-gray-50 border border-gray-100 p-2 rounded-lg ${todo.completed ? 'completed' : ''}`;
        
        const dateBadge = todo.date ? `<span class="mt-0.5 text-[9px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded flex-shrink-0">${todo.date.slice(5)}</span>` : '';
        
        li.innerHTML = `
          <div class="flex items-start gap-2 flex-1 min-w-0">
            <input type="checkbox" ${todo.completed ? 'checked' : ''} class="w-3.5 h-3.5 mt-0.5 text-indigo-600 rounded flex-shrink-0">
            ${dateBadge}
            <span class="text-xs text-gray-700 break-words whitespace-normal flex-1 min-w-0 leading-snug">${todo.text}</span>
          </div>
          <button class="text-gray-400 hover:text-red-500 text-xs ml-2 flex-shrink-0 mt-0.5">✖</button>
        `;
        li.querySelector('input').onchange = e => { ref.child(todo.key).update({ completed: e.target.checked }); if (calendar) calendar.refetchEvents(); };
        li.querySelector('button').onclick = () => { ref.child(todo.key).remove(); if (calendar) calendar.refetchEvents(); };
        list.appendChild(li);
      });
    });
  }

  if (btnLogin) btnLogin.onclick = () => auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
  if (btnLogout) btnLogout.onclick = () => auth.signOut();

  auth.onAuthStateChanged(async user => {
    if (user) {
      const stSnap = await db.ref('students_emails/students').once('value');
      const students = Object.values(stSnap.val() || {});
      const student = students.find(s => s?.email?.toLowerCase() === user.email?.toLowerCase());

      const isActuallyAdmin = user.email && user.email.toLowerCase() === 'mg224080741@gvcs-mg.org';

      if (student) {
        userRole = 'student';
        currentGrade = student.grade;
        currentSchoolLevel = parseInt(currentGrade) <= 9 ? 'middle' : 'high';
        
        db.ref(`users/${user.uid}/info`).update({
          email: student.email,
          name: student.name,
          grade: student.grade
        });

      } else {
        const tcSnap = await db.ref('teachers_emails/teachers').once('value');
        const teachers = Object.values(tcSnap.val() || {});
        const teacher = teachers.find(t => t?.email?.toLowerCase() === user.email?.toLowerCase());
        
        if (teacher) {
          userRole = 'teacher';
          currentSchoolLevel = 'high'; 
        } else {
          userRole = 'student'; 
          currentGrade = 10;
          currentSchoolLevel = 'high';
        }
      }

      const switchDashboardView = (roleToRender) => {
        const studentDash = document.getElementById('student-dashboard');
        const teacherDash = document.getElementById('teacher-dashboard');
        const userDisplay = document.querySelector('#main-screen h2');

        if (roleToRender === 'teacher') {
          studentDash.classList.add('hidden');
          studentDash.classList.remove('grid');
          teacherDash.classList.remove('hidden');
          teacherDash.classList.add('grid');
          
          if (userDisplay) {
            userDisplay.innerText = `${user.displayName} 선생님${isActuallyAdmin ? ' (관리자 권한)' : ''}님, 환영합니다!`;
          }
          initTeacherDashboard(students);
        } else {
          teacherDash.classList.add('hidden');
          teacherDash.classList.remove('grid');
          studentDash.classList.remove('hidden');
          studentDash.classList.add('grid');
          
          if (userDisplay) {
            userDisplay.innerText = `${user.displayName} 학생${isActuallyAdmin ? ' (관리자 권한)' : ''}님, 환영합니다!`;
          }
          
          if (calendar) { setTimeout(() => { calendar.render(); calendar.refetchEvents(); }, 100); }
          setupTodos(user.uid);
          updateDDay();
          initCourseRegistration();
        }
      };

      const adminSelector = document.getElementById('admin-role-selector');
      if (isActuallyAdmin) {
        adminSelector.classList.remove('hidden');
        adminSelector.value = userRole; 
        adminSelector.onchange = (e) => {
          userRole = e.target.value; 
          switchDashboardView(userRole); 
        };
      }

      document.getElementById('login-screen').classList.add('hidden');
      document.getElementById('main-screen').classList.remove('hidden');

      switchDashboardView(userRole);

    } else {
      document.getElementById('login-screen').classList.remove('hidden');
      document.getElementById('main-screen').classList.add('hidden');
    }
  });

  document.getElementById('btn-close-modal')?.addEventListener('click', () => {
    document.getElementById('event-modal').classList.add('hidden');
  });

  document.getElementById('btn-save-event')?.addEventListener('click', () => {
    const dateStr = document.getElementById('event-date').value;
    const title = document.getElementById('event-title').value;
    const timeStr = buildTimeString();
    if (!dateStr || !title.trim()) return alert('내용을 입력해주세요.');
    db.ref(`users/${auth.currentUser.uid}/events`).push().set({ date: dateStr, time: timeStr, title: title.trim() })
      .then(() => { document.getElementById('event-modal').classList.add('hidden'); calendar.refetchEvents(); });
  });

  function openFullTimetableView() {
    document.getElementById('calendar-view').classList.add('hidden');
    document.getElementById('full-timetable-view').classList.remove('hidden');
    const container = document.getElementById('course-list-container');
    if (container) container.parentElement.style.display = currentSchoolLevel === 'middle' ? 'none' : 'flex';
    renderTimetableGrid();
  }

  document.querySelectorAll('.btn-back-calendar').forEach(btn => {
    btn.onclick = () => {
      document.getElementById('full-timetable-view').classList.add('hidden');
      document.getElementById('calendar-view').classList.remove('hidden');
      if (calendar) setTimeout(() => calendar.render(), 10);
    };
  });

  function renderTimetableGrid() {
    const tbody = document.getElementById('full-timetable-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    const weekKeys = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    const blocks = [
      { id: '1', name: '1 Block', time: '08:00~08:50' }, { id: '2', name: '2 Block', time: '09:00~09:50' },
      { id: '3', name: '3 Block', time: '10:20~11:10' }, { id: '4', name: '4 Block', time: '11:20~12:10' },
      { id: 'lunch', name: 'LUNCH', time: '12:10~13:10', type: 'fixed' },
      { id: '5', name: '5 Block', time: '13:10~14:00' }, { id: '6', name: '6 Block', time: '14:10~15:00' },
      { id: '7', name: '7 Block', time: '15:10~15:55' }, { id: '8', name: '8 Block', time: '16:05~16:55' },
      { id: '9', name: '9 Block', time: '17:05~17:55' }
    ];
    blocks.forEach(b => {
      const tr = document.createElement('tr');
      let html = `<td class="border border-gray-300 p-1 text-center text-[9px] ${b.type==='fixed'?'bg-gray-50 font-semibold':'font-medium'} h-[40px]">${b.name}<br><span class="text-[7px] text-gray-500">${b.time}</span></td>`;
      
      weekKeys.forEach(day => {
        if (b.type === 'fixed') {
          html += `<td class="border border-gray-300 bg-gray-50 h-[40px]"></td>`;
        } else if (b.id === '3' && day === 'Mon') {
          html += `<td class="border border-gray-300 bg-indigo-50 font-bold text-indigo-700 h-[40px] text-[10px]">Counseling</td>`;
        } else if (b.id === '3' && day === 'Wed') {
          html += `<td class="border border-gray-300 bg-indigo-50 font-bold text-indigo-700 h-[40px] text-[10px]">Chapel</td>`;
        } else if (b.id === '6' && day === 'Fri') {
          html += `<td class="border border-gray-300 bg-indigo-50 font-bold text-indigo-700 h-[40px] text-[8px]">Club Activity, Student Self-Government Activities</td>`;
        } else {
          html += `<td class="border border-gray-300 p-0 h-[40px]"><div id="tt-${day}-${b.id}" contenteditable="true" placeholder="입력" class="w-full h-full p-1 flex items-center justify-center text-center bg-white hover:bg-gray-50 outline-none transition text-[10px]"></div></td>`;
        }
      });
      tr.innerHTML = html;
      tbody.appendChild(tr);

      if (b.type !== 'fixed' && auth.currentUser) {
        weekKeys.forEach(day => {
          if ((b.id === '3' && day === 'Mon') || (b.id === '3' && day === 'Wed') || (b.id === '6' && day === 'Fri')) return; 
          
          const el = tr.querySelector(`#tt-${day}-${b.id}`);
          db.ref(`users/${auth.currentUser.uid}/timetable/${day}/${b.id}`).on('value', s => { if (document.activeElement !== el) el.innerText = s.val() || ''; });
          el.oninput = debounce(() => {
            const v = el.innerText.trim();
            if (v === '') db.ref(`users/${auth.currentUser.uid}/timetable/${day}/${b.id}`).remove();
            else db.ref(`users/${auth.currentUser.uid}/timetable/${day}/${b.id}`).set(v);
            showSaveStatus('full-save-status');
          });
        });
      }
    });
  }

  function initCourseRegistration() {
    db.ref('elective_subjects').once('value').then(snap => {
      courseDataGlobal = snap.val();
      db.ref('course_registrations').on('value', s => renderCourses(courseDataGlobal, s.val() || {}));
    });
  }

  function renderCourses(data, enrolls) {
    const container = document.getElementById('course-list-container');
    if (!container || !data?.tracks) return;
    container.innerHTML = '';
    
    Object.keys(data.tracks).forEach(track => {
      const courses = Object.values(data.tracks[track]).filter(c => {
        if (!c) return false;
        if (userRole === 'teacher') return true;
        if (currentSchoolLevel === 'high') return true; 
        
        const targetGrades = c.학년 || c.grade || c.대상학년;
        if (targetGrades && currentGrade) {
          const gradesArr = String(targetGrades).match(/\d+/g); 
          if (gradesArr && !gradesArr.includes(String(currentGrade))) {
            return false; 
          }
        }
        return true;
      });

      if (courses.length === 0) return;
      
      const sec = document.createElement('div');
      sec.className = 'bg-white rounded-xl border border-gray-200 p-2 mb-2';
      sec.innerHTML = `<h3 class="text-xs font-bold mb-2">${track}</h3><div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2"></div>`;
      const grid = sec.querySelector('div');
      
      courses.forEach(c => {
        const key = c.영문.replace(/[\.\#\$\/\[\]\s]/g, '_');
        const count = enrolls[key]?.current_enrolled || 0;
        const mine = enrolls[key]?.enrolled_users?.[auth.currentUser.uid];
        const btn = document.createElement('button');
        btn.className = `text-left p-2 rounded-lg border text-[11px] transition ${mine ? 'bg-indigo-50 border-indigo-400' : 'bg-white'}`;
        
        const targetGrades = c.학년 || c.grade || c.대상학년 || '공통';

        btn.innerHTML = `
          <div class="flex justify-between items-start gap-1">
            <strong class="leading-tight">${c.영문}</strong>
            <span class="text-[8px] font-bold text-gray-500 bg-gray-100 px-1 py-0.5 rounded whitespace-nowrap border border-gray-200">Gr.${targetGrades}</span>
          </div>
          <div class="text-[9px] text-gray-500 mt-1">${c.과목}</div>
          <div class="text-[9px] font-semibold text-indigo-500 mt-1">${c.교시 || '교시 미정'}</div>
          <div class="mt-1 text-indigo-600 font-bold">${count}/40</div>
        `;
        btn.onclick = () => toggleCourseRegistration(key, c.영문, c.과목, track, c.교시);
        grid.appendChild(btn);
      });
      container.appendChild(sec);
    });
  }

  function getCourseKeyByEng(engName) {
    if (!courseDataGlobal || !courseDataGlobal.tracks) return null;
    for (let track of Object.keys(courseDataGlobal.tracks)) {
      for (let course of courseDataGlobal.tracks[track]) {
        if (course.영문 === engName) {
          return course.영문.replace(/[\.\#\$\/\[\]\s]/g, '_');
        }
      }
    }
    return null;
  }

  function cancelCourseRegistration(courseKey) {
    return new Promise((resolve) => {
      db.ref(`course_registrations/${courseKey}`).transaction(d => {
        if(d) {
          d.current_enrolled = Math.max(0, (d.current_enrolled || 0) - 1);
          if(d.enrolled_users) d.enrolled_users[auth.currentUser.uid] = null;
        }
        return d;
      }, () => resolve(true));
    });
  }

  function toggleCourseRegistration(key, eng, kor, track, period) {
    const ref = db.ref(`course_registrations/${key}`);
    const parsedPeriods = parsePeriods(period);

    ref.child(`enrolled_users/${auth.currentUser.uid}`).once('value', s => {
      const isMine = s.exists();
      
      if (isMine) {
        if (!confirm('취소하시겠습니까?')) return;
        ref.transaction(d => { 
          if(d) { 
            d.current_enrolled = Math.max(0, (d.current_enrolled || 0) - 1); 
            if(d.enrolled_users) d.enrolled_users[auth.currentUser.uid] = null; 
          } 
          return d; 
        }, (error, committed) => {
          if(committed) {
            parsedPeriods.forEach(p => { db.ref(`users/${auth.currentUser.uid}/timetable/${p.day}/${p.block}`).remove(); });
          }
        });
      } 
      else {
        if (!confirm(`'${kor}' 과목을 신청하시겠습니까?\n(동일한 시간에 이미 신청된 과목이 있다면 자동 취소됩니다.)`)) return;

        db.ref(`users/${auth.currentUser.uid}/timetable`).once('value', async (ttSnap) => {
          const timetable = ttSnap.val() || {};
          let conflictingCourseKeys = new Set();

          parsedPeriods.forEach(p => {
            if (timetable[p.day] && timetable[p.day][p.block]) {
              const existingEng = timetable[p.day][p.block];
              const existingKey = getCourseKeyByEng(existingEng);
              if (existingKey) conflictingCourseKeys.add(existingKey);
            }
          });

          for (const conflictKey of conflictingCourseKeys) {
            await cancelCourseRegistration(conflictKey);
          }

          ref.transaction(d => {
            if (!d) d = { current_enrolled: 0, enrolled_users: {} };
            if (!d.enrolled_users) d.enrolled_users = {}; 
            
            if ((d.current_enrolled || 0) < 40) { 
              d.current_enrolled = (d.current_enrolled || 0) + 1; 
              d.enrolled_users[auth.currentUser.uid] = true; 
              return d; 
            } else {
              return undefined; 
            }
          }, (error, committed, snapshot) => {
            if (error) {
              console.error("신청 중 오류 발생:", error);
              alert("통신 오류가 발생했습니다. 다시 시도해주세요.");
            } else if (!committed) {
              alert("⚠️ 앗! 방금 전 남은 자리가 모두 마감되어 신청이 취소되었습니다. (정원 초과)");
            } else if (committed && snapshot.val()) {
              parsedPeriods.forEach(p => {
                db.ref(`users/${auth.currentUser.uid}/timetable/${p.day}/${p.block}`).set(eng);
              });
            }
          });
        });
      }
    });
  }

  function updateDDay() {
    const container = document.getElementById('d-day-container');
    if(!container) return;
    fetchAndParseEvents().then(evs => {
      const today = new Date(); today.setHours(0,0,0,0);
      const upcoming = evs.filter(e => e.rawDate >= today).sort((a,b) => a.rawDate - b.rawDate).slice(0,3);
      container.innerHTML = upcoming.map(e => {
        const diff = Math.ceil((e.rawDate - today) / (86400000));
        return `<div class="flex justify-between p-2 bg-gray-50 rounded mb-1 text-[11px]"><strong>${e.title}</strong><span class="text-indigo-600 font-bold">${diff===0?'TODAY':'D-'+diff}</span></div>`;
      }).join('');
    });
  }

  function initTeacherDashboard(studentsList) {
    const dDayContainer = document.getElementById('teacher-d-day-container');
    fetchAndParseEvents().then(evs => {
      const today = new Date(); today.setHours(0,0,0,0);
      const upcoming = evs.filter(e => e.rawDate >= today).sort((a,b) => a.rawDate - b.rawDate).slice(0, 5);
      dDayContainer.innerHTML = upcoming.map(e => {
        const diff = Math.ceil((e.rawDate - today) / (86400000));
        return `<div class="flex justify-between p-2 bg-white border border-gray-100 rounded mb-2 text-xs shadow-sm">
                  <strong>${e.title}</strong>
                  <span class="text-indigo-600 font-bold">${diff === 0 ? 'TODAY' : 'D-' + diff}</span>
                </div>`;
      }).join('');
    });

    const tabsContainer = document.getElementById('teacher-grade-tabs');
    const grades = [...new Set(studentsList.map(s => s.grade))].filter(Boolean).sort((a,b) => a - b);
    tabsContainer.innerHTML = '';
    
    grades.forEach((grade, idx) => {
      const btn = document.createElement('button');
      btn.className = `px-3 py-1.5 rounded-full text-xs font-bold transition border ${idx === 0 ? 'bg-indigo-600 text-white border-indigo-600 shadow-md' : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-100'}`;
      btn.innerText = `Grade ${grade}`;
      
      btn.onclick = () => {
        Array.from(tabsContainer.children).forEach(b => {
          b.classList.remove('bg-indigo-600', 'text-white', 'border-indigo-600', 'shadow-md');
          b.classList.add('bg-white', 'text-gray-600', 'border-gray-300');
        });
        btn.classList.add('bg-indigo-600', 'text-white', 'border-indigo-600', 'shadow-md');
        btn.classList.remove('bg-white', 'text-gray-600', 'border-gray-300');
        
        renderTeacherStudentGrid(grade, studentsList);
      };
      tabsContainer.appendChild(btn);
    });

    if (grades.length > 0) renderTeacherStudentGrid(grades[0], studentsList);

    document.getElementById('btn-close-teacher-tt').onclick = () => {
      document.getElementById('teacher-selected-student').innerText = '왼쪽에서 학생을 선택해주세요.';
      document.getElementById('teacher-student-timetable').innerHTML = '';
      document.getElementById('btn-close-teacher-tt').classList.add('hidden');
    };
  }

  function renderTeacherStudentGrid(grade, studentsList) {
    const grid = document.getElementById('teacher-student-grid');
    grid.innerHTML = '';
    
    const filtered = studentsList.filter(s => s.grade == grade).sort((a,b) => a.name.localeCompare(b.name));
    
    filtered.forEach(student => {
      const card = document.createElement('div');
      card.className = 'teacher-student-card bg-white border border-gray-200 p-3 rounded-xl cursor-pointer transition text-center flex flex-col items-center gap-2';
      
      const initial = student.name ? student.name.charAt(0) : 'S';
      
      card.innerHTML = `
        <div class="w-10 h-10 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center font-bold text-base">${initial}</div>
        <div>
          <div class="font-bold text-gray-800 text-sm">${student.name}</div>
          <div class="text-[10px] text-gray-500">Grade ${student.grade} - Class ${student.classNum}</div>
        </div>
      `;
      card.onclick = () => loadTeacherStudentTimetable(student);
      grid.appendChild(card);
    });
  }

  function loadTeacherStudentTimetable(student) {
    document.getElementById('teacher-selected-student').innerHTML = `<span class="font-bold text-indigo-600">${student.name}</span> 학생이 선택한 실제 수강 내역`;
    document.getElementById('btn-close-teacher-tt').classList.remove('hidden');
    
    const ttContainer = document.getElementById('teacher-student-timetable');
    ttContainer.innerHTML = '<div class="text-center p-4 text-gray-400 text-xs mt-4">데이터를 불러오는 중...</div>';

    Promise.all([
      db.ref('users').once('value'),
      db.ref('elective_subjects').once('value')
    ]).then(([usersSnap, courseSnap]) => {
      const courseData = courseSnap.val();
      let studentTimetable = null;

      usersSnap.forEach(child => {
        const userData = child.val();
        if (userData.info && userData.info.email === student.email) {
          studentTimetable = userData.timetable || {};
        }
      });

      if (!studentTimetable) {
        ttContainer.innerHTML = `<div class="text-gray-500 text-center py-6 text-xs">
          아직 수강신청을 안 했거나, 시스템에 접속한 적이 없는 학생입니다.<br>
          <span class="text-[10px] text-gray-400 block mt-2">(※ 학생이 1회 이상 로그인해야 데이터가 연동됩니다.)</span>
        </div>`;
        return;
      }

      const enrolledEngNames = new Set();
      Object.keys(studentTimetable).forEach(day => {
        Object.keys(studentTimetable[day]).forEach(block => {
          enrolledEngNames.add(studentTimetable[day][block]);
        });
      });

      if (enrolledEngNames.size === 0) {
        ttContainer.innerHTML = '<div class="text-gray-500 text-center py-6 text-xs">수강 신청한 과목이 없습니다.</div>';
        return;
      }

      let html = '<ul class="space-y-2 mt-2">';
      let count = 0;
      
      if (courseData && courseData.tracks) {
        Object.keys(courseData.tracks).forEach(track => {
          courseData.tracks[track].forEach(sub => {
            if (enrolledEngNames.has(sub.영문)) {
              html += `
                <li class="bg-white p-3 rounded-lg border border-indigo-200 shadow-sm transition hover:shadow-md">
                  <div class="flex justify-between items-start mb-1">
                    <span class="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100">${track}</span>
                    <span class="text-[9px] text-gray-500 font-semibold">${sub.교시 || '교시 미정'}</span>
                  </div>
                  <div class="font-bold text-gray-800 text-xs mt-1">${sub.과목}</div>
                  <div class="text-[10px] text-gray-500 mt-0.5">${sub.영문}</div>
                </li>`;
              count++;
            }
          });
        });
      }
      
      if (count === 0) {
        html += '<li class="text-gray-500 text-center py-6 text-xs">신청한 선택과목 상세 정보를 찾을 수 없습니다.</li>';
      }
      html += '</ul>';

      html += `<button id="btn-show-full-tt" class="w-full mt-4 py-2 bg-gray-800 text-white text-sm rounded-lg font-bold hover:bg-black transition shadow-sm flex items-center justify-center gap-2">
                 🗓 학생 전체 시간표 보기
               </button>`;

      ttContainer.innerHTML = html;

      setTimeout(() => {
        const btnShowTT = document.getElementById('btn-show-full-tt');
        if (btnShowTT) {
          btnShowTT.onclick = () => showTeacherStudentFullTimetableModal(student, studentTimetable);
        }
      }, 0);
    });
  }

  function showTeacherStudentFullTimetableModal(student, timetable) {
    let modal = document.getElementById('teacher-tt-modal');
    
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'teacher-tt-modal';
      modal.className = 'fixed inset-0 flex items-center justify-center bg-black bg-opacity-50 z-[70] hidden';
      document.body.appendChild(modal);
    }

    const weekKeys = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    const blocks = [
      { id: '1', name: '1 Block', time: '08:00~08:50' }, { id: '2', name: '2 Block', time: '09:00~09:50' },
      { id: '3', name: '3 Block', time: '10:20~11:10' }, { id: '4', name: '4 Block', time: '11:20~12:10' },
      { id: 'lunch', name: 'LUNCH', time: '12:10~13:10', type: 'fixed' },
      { id: '5', name: '5 Block', time: '13:10~14:00' }, { id: '6', name: '6 Block', time: '14:10~15:00' },
      { id: '7', name: '7 Block', time: '15:10~15:55' }, { id: '8', name: '8 Block', time: '16:05~16:55' },
      { id: '9', name: '9 Block', time: '17:05~17:55' }
    ];

    let tbodyHtml = '';
    blocks.forEach(b => {
      tbodyHtml += `<tr>
        <td class="border border-gray-300 p-1 text-center text-[9px] ${b.type==='fixed'?'bg-gray-50 font-semibold':'font-medium'} h-[40px]">${b.name}<br><span class="text-[7px] text-gray-500">${b.time}</span></td>`;
      
      weekKeys.forEach(day => {
        if (b.type === 'fixed') {
          tbodyHtml += `<td class="border border-gray-300 bg-gray-50 h-[40px]"></td>`;
        } else if (b.id === '3' && day === 'Mon') {
          tbodyHtml += `<td class="border border-gray-300 bg-indigo-50 font-bold text-indigo-700 h-[40px] text-[10px] text-center align-middle">Counseling</td>`;
        } else if (b.id === '3' && day === 'Wed') {
          tbodyHtml += `<td class="border border-gray-300 bg-indigo-50 font-bold text-indigo-700 h-[40px] text-[10px] text-center align-middle">Chapel</td>`;
        } else if (b.id === '6' && day === 'Fri') {
          tbodyHtml += `<td class="border border-gray-300 bg-indigo-50 font-bold text-indigo-700 h-[40px] text-[8px] text-center align-middle">Club Activity, Student Self-Government Activities</td>`;
        } else {
          const subject = (timetable && timetable[day] && timetable[day][b.id]) ? timetable[day][b.id] : '';
          tbodyHtml += `<td class="border border-gray-300 p-1 h-[40px] text-center text-[10px] font-semibold text-gray-800 align-middle bg-white break-words">${subject}</td>`;
        }
      });
      tbodyHtml += `</tr>`;
    });

    modal.innerHTML = `
      <div class="paper-card w-full max-w-4xl p-5 rounded-xl relative shadow-2xl max-h-[90vh] flex flex-col m-4">
        <div class="flex justify-between items-center mb-4 flex-shrink-0">
          <h2 class="text-lg font-bold text-gray-800 flex items-center gap-2">
            🧑‍🎓 <span class="text-indigo-600">${student.name}</span> 학생의 전체 시간표
          </h2>
          <button id="btn-close-tt-modal" class="text-gray-400 hover:text-red-500 text-2xl font-bold transition outline-none leading-none">&times;</button>
        </div>
        <div class="flex-1 overflow-auto custom-scrollbar border border-gray-200 rounded-lg bg-white shadow-inner">
          <table class="w-full border-collapse table-fixed min-w-[500px]">
            <thead class="sticky top-0 bg-gray-100 shadow-sm z-10">
              <tr class="text-gray-700">
                <th class="border border-gray-300 p-1.5 w-16 text-[11px]">시간</th>
                <th class="border border-gray-300 p-1.5 w-1/5 text-blue-700 text-[11px]">월</th>
                <th class="border border-gray-300 p-1.5 w-1/5 text-[11px]">화</th>
                <th class="border border-gray-300 p-1.5 w-1/5 text-[11px]">수</th>
                <th class="border border-gray-300 p-1.5 w-1/5 text-[11px]">목</th>
                <th class="border border-gray-300 p-1.5 w-1/5 text-blue-700 text-[11px]">금</th>
              </tr>
            </thead>
            <tbody>${tbodyHtml}</tbody>
          </table>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');

    document.getElementById('btn-close-tt-modal').onclick = () => {
      modal.classList.add('hidden');
    };
    
    modal.onclick = (e) => {
      if (e.target === modal) {
        modal.classList.add('hidden');
      }
    };
  }
});