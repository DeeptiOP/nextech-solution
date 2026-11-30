(function () {
  const style = document.createElement('style');
  style.textContent = `
    body{background:#f1f4fb}
    .top,.nav{display:none!important}
    main{max-width:500px;margin:0 auto;padding:0 12px 94px}
    #screen{min-height:0;padding:0}
    #bottomnav{left:50%;width:min(100%,500px);display:flex;gap:0;padding:6px 5px max(6px,env(safe-area-inset-bottom));border-radius:16px 16px 0 0;background:#fff;box-shadow:0 -4px 18px #122e5d18}
    #bottomnav button{position:relative;min-width:0;min-height:48px;flex:1;gap:2px;padding:3px 1px;background:transparent;color:#566783;font-size:10px;font-weight:600}
    #bottomnav button span{display:flex;align-items:center;justify-content:center;height:23px;font-size:18px}
    #bottomnav button span svg{width:20px;height:20px}
    #bottomnav button.selected{background:transparent!important;color:#075ed5}
    #bottomnav button.selected:after{position:absolute;right:13px;bottom:-6px;left:13px;height:3px;border-radius:4px;background:#075ed5;content:""}
    .nt-dashboard{display:grid;gap:11px;margin:0 auto}
    .nt-hero{position:relative;isolation:isolate;overflow:hidden;height:160px;margin:0 -12px;padding:12px 17px 26px;border-radius:0 0 30px 30px;color:#fff;background:linear-gradient(125deg,#061c53 0%,#0755a8 62%,#0879d7 100%)}
    .nt-hero.owner{background:linear-gradient(125deg,#1d1556 0%,#48218a 60%,#6950c3 100%)}
    .nt-hero:before{position:absolute;z-index:-1;right:0;bottom:15px;width:62%;height:100px;background:linear-gradient(180deg,#ffffff00,#ffffff16),linear-gradient(90deg,transparent 0 8%,#0d4c91 8% 17%,transparent 17% 21%,#0b4488 21% 32%,transparent 32% 36%,#0b579c 36% 49%,transparent 49% 53%,#0b4387 53% 66%,transparent 66% 70%,#0e5ca4 70% 83%,transparent 83%);clip-path:polygon(0 43%,12% 43%,12% 26%,23% 26%,23% 48%,35% 48%,35% 8%,49% 8%,49% 39%,60% 39%,60% 0,74% 0,74% 33%,86% 33%,86% 15%,100% 15%,100% 100%,0 100%);opacity:.48;content:""}
    .nt-hero:after{position:absolute;right:-5%;bottom:-19px;left:-5%;height:36px;border-radius:50% 50% 0 0/65% 65% 0 0;background:#f1f4fb;content:""}
    .nt-hero-top,.nt-profile-row,.nt-logo,.nt-header-actions,.nt-role-line,.nt-date-pill{display:flex;align-items:center}
    .nt-hero-top,.nt-profile-row{position:relative;z-index:1;justify-content:space-between}
    .nt-logo{gap:7px}
    .nt-logo-mark{width:39px;height:34px;flex:0 0 39px}
    .nt-logo-copy{line-height:1}
    .nt-logo-name{font-size:15px;font-weight:900;letter-spacing:.5px;white-space:nowrap}
    .nt-logo-name em{color:#ffcf24;font-style:normal}
    .nt-logo-caption{margin-top:4px;font-size:8px;font-weight:700;letter-spacing:3.2px;text-align:center}
    .nt-header-actions{gap:6px}
    .nt-header-icon{position:relative;display:grid;place-items:center;width:34px;height:34px;padding:0;border:1px solid #ffffff3b;border-radius:50%;background:#ffffff18;color:#fff}
    .nt-header-icon svg{width:19px;height:19px}
    .nt-profile-row{justify-content:flex-start;gap:9px;margin-top:13px}
    .nt-avatar{display:grid;place-items:center;width:51px;height:51px;flex:0 0 51px;border:2px solid #fff;border-radius:50%;background:linear-gradient(145deg,#fff,#bcdcff);box-shadow:0 2px 8px #001a4c55;color:#0c3e80;font-size:16px;font-weight:800}
    .nt-hero.owner .nt-avatar{color:#452178}
    .nt-profile-copy{min-width:0;flex:1}
    .nt-person-name{overflow:hidden;margin:0;color:#fff;font-size:14px;font-weight:800;text-overflow:ellipsis;white-space:nowrap}
    .nt-role-line{gap:4px;margin-top:5px;color:#e3efff;font-size:11px}
    .nt-role-line svg{width:14px;height:14px;color:#69bdff}
    .nt-hero.owner .nt-role-line svg{color:#ffd447}
    .nt-date-pill{gap:5px;max-width:112px;min-height:34px;padding:5px 8px;border:1px solid #ffffff72;border-radius:22px;background:#071e4b66;color:#fff;font-size:9px;font-weight:700;line-height:1.15}
    .nt-date-pill svg{width:15px;height:15px;flex:0 0 15px}
    .nt-attendance-panel{display:flex;align-items:center;min-height:72px;margin-top:-3px;padding:8px 10px;border:1px solid #e0e8f4;border-radius:17px;background:#fff;box-shadow:0 4px 14px #143b7415}
    .nt-today-status{display:flex;align-items:center;min-width:0;flex:1;gap:8px;padding-right:8px}
    .nt-status-check{display:grid;place-items:center;width:39px;height:39px;flex:0 0 39px;border-radius:50%;background:#10a35a;color:#fff}
    .nt-status-check svg{width:22px;height:22px}
    .nt-status-copy{min-width:0}
    .nt-eyebrow{display:block;color:#34435a;font-size:9px;font-weight:700}
    .nt-status-value{display:block;margin-top:3px;color:#07843f;font-size:16px;font-weight:900}
    .nt-chevron{width:15px;height:15px;flex:0 0 15px;color:#304158}
    .nt-month-summary{display:flex;align-items:center;justify-content:space-between;min-width:0;flex:1;padding-left:9px;border-left:1px solid #dfe7f3}
    .nt-month-copy{min-width:0}
    .nt-month-value{display:block;margin-top:4px;color:#142847;font-size:15px;font-weight:900;white-space:nowrap}
    .nt-ring{display:grid;place-items:center;width:44px;height:44px;flex:0 0 44px;border-radius:50%;background:conic-gradient(#09a55a calc(var(--rate)*1%),#dce8f4 0)}
    .nt-ring:before{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:#fff;color:#15844d;font-size:10px;font-weight:900;content:attr(data-label)}
    .nt-section-heading{display:flex;align-items:center;justify-content:space-between;margin:1px 2px 7px;color:#133b85;font-size:13px;font-weight:900}
    .nt-section-heading span{display:flex;align-items:center;gap:6px}
    .nt-section-heading svg{width:17px;height:17px;color:#155fd1}
    .nt-section-link{padding:3px 0;background:transparent;color:#145dcc;font-size:10px;font-weight:700}
    .nt-module-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
    .nt-module-card{display:flex;min-width:0;min-height:101px;flex-direction:column;align-items:center;justify-content:flex-start;gap:4px;padding:10px 4px 8px;border:1px solid #e2e8f2;border-radius:16px;background:#fff;color:#13294c;text-align:center;box-shadow:0 4px 12px #163c7411}
    .nt-module-card:active,.nt-quick-card:active{transform:scale(.98)}
    .nt-module-icon{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;color:var(--icon)}
    .nt-module-icon svg{width:25px;height:25px}
    .nt-module-card b{display:block;min-height:27px;font-size:10px;font-weight:800;line-height:1.2}
    .nt-module-card small{display:block;max-width:96px;color:#4f607b;font-size:8px;line-height:1.18}
    .nt-module-card:after{align-self:flex-end;margin-top:auto;color:var(--icon);font-size:11px;font-weight:900;content:"›"}
    .nt-module-card.blue{--icon:#0874ea;background:linear-gradient(145deg,#fff,#eef6ff)}
    .nt-module-card.green{--icon:#0aa75a;background:linear-gradient(145deg,#fff,#edfff4)}
    .nt-module-card.orange{--icon:#f29a00;background:linear-gradient(145deg,#fff,#fff5e3)}
    .nt-module-card.purple{--icon:#8749ec;background:linear-gradient(145deg,#fff,#f6efff)}
    .nt-module-card.teal{--icon:#09a2ad;background:linear-gradient(145deg,#fff,#eafcff)}
    .nt-module-card.cyan{--icon:#04a3b0;background:linear-gradient(145deg,#fff,#e8fbff)}
    .nt-module-card.red{--icon:#e54867;background:linear-gradient(145deg,#fff,#fff0f3)}
    .nt-module-card.pink{--icon:#ed4667;background:linear-gradient(145deg,#fff,#fff0f3)}
    .nt-job-section{padding:10px;border:1px solid #dce8f7;border-radius:16px;background:linear-gradient(135deg,#edf5ff,#fff);box-shadow:0 4px 12px #163c7410}
    .nt-job-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:-2px 2px 8px;color:#52637b;font-size:9px}
    .nt-job-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
    .nt-job-actions .nt-module-card{min-height:77px}
    .nt-month-card{padding:11px 9px;border:1px solid #dbe7f6;border-radius:17px;background:linear-gradient(135deg,#e9f2ff,#f7faff);box-shadow:0 4px 12px #163c7410}
    .nt-month-status-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
    .nt-month-status{min-width:0;padding:8px 3px;border:1px solid #e1e9f4;border-radius:12px;background:#fff;text-align:center}
    .nt-month-status svg{width:17px;height:17px}
    .nt-month-status strong{display:block;margin-top:3px;color:#142847;font-size:13px}
    .nt-month-status small{display:block;margin-top:2px;color:#495c78;font-size:8px;line-height:1.15}
    .nt-owner-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
    .nt-auto-attendance-summary{padding:9px 11px;border:1px solid #dce8f7;border-radius:11px;background:#f1f6ff;color:#425875;font-size:10px}
    .nt-owner-stat{min-height:79px;padding:8px 3px;border:1px solid #e0e7f2;border-radius:14px;background:#fff;box-shadow:0 4px 12px #19396412;text-align:center}
    .nt-owner-stat-icon{display:grid;place-items:center;width:23px;height:23px;margin:0 auto 3px;color:var(--stat)}
    .nt-owner-stat-icon svg{width:20px;height:20px}
    .nt-owner-stat-label{min-height:23px;color:#273852;font-size:8px;font-weight:700;line-height:1.15}
    .nt-owner-stat-value{margin-top:2px;color:#10294a;font-size:15px;font-weight:900}
    .nt-owner-stat.blue{--stat:#1763d5;background:#f0f5ff}
    .nt-owner-stat.green{--stat:#119b55;background:#effbf4}
    .nt-owner-stat.red{--stat:#df3750;background:#fff1f3}
    .nt-owner-stat.orange{--stat:#ee9a00;background:#fff7e9}
    .nt-admin-error{padding:9px 11px;border:1px solid #ffd0d0;border-radius:11px;background:#fff3f3;color:#9e2830;font-size:10px}
    .nt-analytics-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
    .nt-chart-card{min-width:0;padding:11px;border:1px solid #e0e8f3;border-radius:15px;background:#fff;box-shadow:0 4px 12px #143b7410}
    .nt-chart-title{margin:0 0 9px;color:#243953;font-size:10px;font-weight:800}
    .nt-week-chart{display:flex;align-items:flex-end;justify-content:space-around;height:84px;gap:6px;border-bottom:1px solid #e8edf4}
    .nt-week-column{display:flex;height:100%;flex:1;flex-direction:column;align-items:center;justify-content:flex-end;gap:3px}
    .nt-week-bar{width:55%;min-height:3px;border-radius:5px 5px 0 0;background:linear-gradient(180deg,#19b979,#0775e8)}
    .nt-week-column b{color:#314862;font-size:8px}
    .nt-week-column small{padding:4px 0;color:#75849a;font-size:7px}
    .nt-job-chart{display:grid;gap:9px}
    .nt-job-bar-label{display:flex;justify-content:space-between;margin-bottom:3px;color:#52637b;font-size:8px}
    .nt-job-bar-track{overflow:hidden;height:7px;border-radius:8px;background:#edf1f7}
    .nt-job-bar-fill{height:100%;border-radius:8px;background:#196be0}
    .nt-job-bar-fill.complete{background:#10a35a}
    .nt-job-bar-fill.pending{background:#efa400}
    .nt-finance-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
    .nt-finance-item{padding:9px;border:1px solid #e7edf5;border-radius:11px;background:#f8faff}
    .nt-finance-item small{display:block;color:#66758a;font-size:8px}
    .nt-finance-item b{display:block;margin-top:4px;color:#1b3150;font-size:12px}
    .nt-finance-item em{display:block;margin-top:3px;color:#8794a7;font-size:7px;font-style:normal}
    .nt-overview-card,.nt-activity-card{padding:12px;border:1px solid #e0e8f3;border-radius:17px;background:#fff;box-shadow:0 4px 14px #143b7413}
    .nt-overview-body{display:grid;grid-template-columns:40% 60%;align-items:center;margin-top:7px}
    .nt-attendance-rate{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:111px;border-right:1px solid #dce5f1}
    .nt-rate-ring{display:grid;place-items:center;width:74px;height:74px;border-radius:50%;background:conic-gradient(#079c58 calc(var(--rate)*1%),#dce8f2 0)}
    .nt-rate-ring:before{display:grid;place-items:center;width:58px;height:58px;border-radius:50%;background:#fff;color:#10294a;font-size:15px;font-weight:900;content:attr(data-label)}
    .nt-rate-label{margin-top:6px;color:#142847;font-size:10px;font-weight:800;text-align:center}
    .nt-overview-list{display:grid;gap:10px;padding-left:10px}
    .nt-overview-item{display:grid;grid-template-columns:23px 1fr;align-items:center;gap:7px}
    .nt-overview-icon{display:grid;place-items:center;color:var(--item)}
    .nt-overview-icon svg{width:20px;height:20px}
    .nt-overview-copy small{display:block;color:#50617b;font-size:8px}
    .nt-overview-copy b{display:block;margin-top:2px;color:#142847;font-size:12px}
    .nt-overview-copy em{display:block;margin-top:1px;color:#8693a7;font-size:7px;font-style:normal}
    .nt-owner-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    .nt-quick-card{display:flex;min-width:0;min-height:68px;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:7px 3px;border:1px solid #e2e8f2;border-radius:14px;background:#fff;color:#15294a;box-shadow:0 4px 12px #163c7410}
    .nt-quick-icon{display:grid;place-items:center;width:24px;height:24px;color:var(--quick)}
    .nt-quick-icon svg{width:21px;height:21px}
    .nt-quick-card b{max-width:88px;font-size:8px;line-height:1.12;text-align:center}
    .nt-quick-card.blue{--quick:#1763d5;background:#f1f6ff}
    .nt-quick-card.green{--quick:#119b55;background:#effbf4}
    .nt-quick-card.purple{--quick:#8244dc;background:#f8f2ff}
    .nt-quick-card.orange{--quick:#ee9700;background:#fff7e9}
    .nt-quick-card.red{--quick:#df3750;background:#fff1f3}
    .nt-activity-list{display:grid;gap:0}
    .nt-activity-row{display:grid;grid-template-columns:28px 1fr auto;align-items:center;gap:8px;padding:9px 0;border-top:1px solid #edf1f7}
    .nt-activity-mark{display:grid;place-items:center;width:23px;height:23px;border-radius:50%;background:#e8f8ee;color:#118447}
    .nt-activity-mark svg{width:15px;height:15px}
    .nt-activity-copy b{display:block;overflow:hidden;color:#162a49;font-size:10px;text-overflow:ellipsis;white-space:nowrap}
    .nt-activity-copy small{display:block;margin-top:3px;color:#64738a;font-size:8px}
    .nt-activity-status{padding:4px 7px;border-radius:12px;background:#e6f8ec;color:#108148;font-size:8px;font-weight:800}
    .nt-empty{padding:12px 8px;color:#718096;font-size:10px;text-align:center}
    .nt-more-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
    .nt-more-card{display:flex;align-items:center;gap:9px;min-height:67px;padding:10px;border:1px solid #e0e8f3;border-radius:14px;background:#fff;color:#15294a;text-align:left}
    .nt-more-card svg{width:21px;height:21px;color:#1763d5}
    .nt-more-card b{font-size:10px}
    .employee-management{display:grid;gap:12px}
    .employee-create-form,.employee-profile-card{min-width:0;padding:13px;border:1px solid #dfe8f4;border-radius:13px;background:#f9fbff}
    .employee-create-form h3,.employee-directory-heading h3{margin:0}
    .employee-create-fields,.employee-profile-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
    .employee-create-form>button{margin-top:12px}
    .employee-profile-list{display:grid;gap:9px}
    .employee-profile-phone{display:flex;min-width:0;flex-direction:column;justify-content:center;gap:5px}
    .employee-profile-phone span{font-size:12px;font-weight:700}
    .employee-profile-phone strong{overflow-wrap:anywhere;color:#334762;font-size:13px}
    .employee-profile-active{align-self:end;min-height:40px}
    .employee-management-actions{display:flex;gap:8px;margin-top:10px}
    .employee-management-actions button{flex:1}
    .employee-directory-heading,.employee-detail-header{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .employee-directory-actions{display:flex;gap:7px;flex-wrap:wrap}
    .employee-directory-actions button{padding:9px 10px}
    .employee-table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
    .employee-table-wrap table{min-width:590px}
    .employee-table-phone{white-space:nowrap}
    .employee-open-button{min-height:0;padding:4px 0;background:transparent;color:#0752a7;text-align:left;text-decoration:underline}
    .employee-view-button{min-height:36px;padding:7px 9px}
    .employee-state-pill{display:inline-block;padding:4px 8px;border-radius:20px;font-size:12px;font-weight:700;white-space:nowrap}
    .employee-state-pill.is-active{background:#e5f7ec;color:#107340}
    .employee-state-pill.is-inactive{background:#fff0d9;color:#875b08}
    .employee-detail-header h2{margin:0}
    .employee-detail-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .employee-attendance-month{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
    .employee-attendance-month button{min-width:42px}
    .calendar-weekday{min-height:32px;padding:5px 2px;border:0;background:transparent;color:#536783}
    .calendar-blank{border-color:transparent;background:transparent}
    .attendance-mark-actions{flex-wrap:wrap}
    .attendance-mark-actions button{min-width:100px}
    @media(max-width:600px){
      .employee-create-fields,.employee-profile-fields{grid-template-columns:minmax(0,1fr);gap:5px}
      .employee-detail-fields{grid-template-columns:minmax(0,1fr);gap:5px}
      .attendance-mark-actions button{flex:1 1 28%}
      .employee-profile-card,.employee-create-form{padding:11px}
      .employee-management-actions button{min-width:0;padding:9px 7px;font-size:12px}
      .employee-directory-heading,.employee-detail-header{align-items:flex-start;flex-direction:column}
      .employee-directory-actions{width:100%}
      .employee-directory-actions button{flex:1}
    }
    @media(max-width:350px){
      .nt-hero{padding-right:12px;padding-left:12px}
      .nt-logo-name{font-size:13px}
      .nt-date-pill{max-width:99px;font-size:8px}
      .nt-module-grid{gap:5px}
      .nt-module-card{min-height:98px;padding-right:2px;padding-left:2px}
      .nt-module-card b{font-size:9px}
      .nt-overview-card,.nt-activity-card{padding:10px}
    }
    @media(max-width:380px){.nt-analytics-grid{grid-template-columns:1fr}}
  `;
  document.head.appendChild(style);

  let dashboardDataRequested = false;
  const originalRender = window.render;
  const originalGo = window.go;

  const paths = {
    logo: '<path d="M3 7.5 16 3l13 4.5v17L16 29l-13-4.5z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="12" r="1.5" fill="#ffcf24"/><circle cx="15" cy="10" r="1.5" fill="#ffcf24"/><circle cx="10" cy="18" r="1.5" fill="#ffcf24"/><path d="m14 15 5-3v7l-5-3z" fill="#ffcf24"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    settings: '<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m19.4 15 .1.1 1.4 1.1-1.5 2.6-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-3l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.5-2.6 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.5-2.6 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8h3l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.5 2.6-1.4 1.1a7 7 0 0 1 0 1.7Z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h3m-3 3h7"/>',
    check: '<path d="m5 12 4 4L19 6" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
    attendance: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 10h16m-12 5 2 2 4-4"/>',
    car: '<path d="m5 11 2-5h10l2 5m-15 0h16l1 7H3l1-7Zm2 7v2m12-2v2"/><circle cx="7" cy="15" r="1"/><circle cx="17" cy="15" r="1"/>',
    cart: '<path d="M3 4h2l2.2 11.2A2 2 0 0 0 9.2 17h8.6a2 2 0 0 0 1.9-1.4L22 8H6"/><circle cx="10" cy="21" r="1"/><circle cx="18" cy="21" r="1"/>',
    document: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7m-7 4h7m-7 4h4"/>',
    wallet: '<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M3 9h18m-6 6h3"/><path d="M6 6V4h12"/>',
    group: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20v-2a6 6 0 0 1 12 0v2zm13-6a5 5 0 0 1 5 5v1h-4"/>',
    chart: '<path d="M4 20V11m6 9V5m6 15v-7m6 7H2"/>',
    pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    camera: '<path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/>',
    people: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m12-13a4 4 0 0 1 0 8m4 5v-2a4 4 0 0 0-3-3.9"/><circle cx="10" cy="7" r="4"/>',
    cross: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
    palm: '<path d="M12 21c-4-3-6-7-6-10V5a1 1 0 0 1 2 0v5-8a1 1 0 0 1 2 0v8-9a1 1 0 0 1 2 0v9-7a1 1 0 0 1 2 0v8l2-3a1.5 1.5 0 0 1 2 2l-3 6c-1 2-2 3-3 5z"/>',
    money: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v4c0 1.7 3.6 3 8 3s8-1.3 8-3V6m-16 4v4c0 1.7 3.6 3 8 3m8-7v3m-16 1v4c0 1.7 3.6 3 8 3m8-7v3"/><path d="m17 17 2 2 4-4"/>',
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/>',
    approval: '<path d="M5 3h14v18H5z"/><path d="m8 12 2.5 2.5L16 9"/>',
    chevron: '<path d="m9 18 6-6-6-6"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
  };

  function icon(name, className) {
    return `<svg class="${className || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.document}</svg>`;
  }

  function initials(name) {
    return String(name || 'Employee')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join('');
  }

  function displayDate() {
    return new Date().toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }

  function monthStart() {
    return today().slice(0, 7);
  }

  function statusCounts(records) {
    const counts = {
      present: 0,
      halfDay: 0,
      absent: 0,
      paidLeave: 0,
      unpaidLeave: 0,
      late: 0,
      onDuty: 0
    };
    records.forEach((record) => {
      const status = String(record.status || '').toLowerCase().replace(/[\s_-]/g, '');
      if (status === 'present' || status === 'checkedout') counts.present += 1;
      else if (status === 'halfday') counts.halfDay += 1;
      else if (status === 'absent') counts.absent += 1;
      else if (status === 'paidleave' || status === 'leave') counts.paidLeave += 1;
      else if (status === 'unpaidleave') counts.unpaidLeave += 1;
      else if (status === 'late') counts.late += 1;
      else if (status === 'onduty') counts.onDuty += 1;
    });
    return counts;
  }

  function attendanceRate(records) {
    const counts = statusCounts(records);
    const workingDays =
      counts.present + counts.late + counts.onDuty + counts.absent + counts.halfDay;
    if (!workingDays) return null;
    return Math.round(
      ((counts.present + counts.late + counts.onDuty + counts.halfDay * 0.5) /
        workingDays) *
        100
    );
  }

  function currentJobs() {
    return typeof jobRecords === 'function' ? jobRecords() : [];
  }

  function jobStatus(job) {
    return typeof jobWorkflowStatus === 'function'
      ? jobWorkflowStatus(job)
      : String(job.status || '');
  }

  function requestDashboardData() {
    if (dashboardDataRequested || !androidEmployee) return;
    dashboardDataRequested = true;
    AndroidEmployee.loadAttendance();
    AndroidEmployee.loadJobs();
    AndroidEmployee.watchJobs();
    if (!employeeRosterLoading) {
      AndroidEmployee.loadEmployees();
    }
  }

  function dateLabel(date) {
    if (!date) return 'Date unavailable';
    return String(date);
  }

  function previousDateKey() {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function employeeDashboard() {
    const name = people[current] || 'Employee';
    const role = AndroidEmployee.getEmployeeRole();
    const roleLabel = typeof attendanceRoleLabel === 'function'
      ? attendanceRoleLabel(role)
      : 'Technician';
    const attendanceRows = (db.attendance || []).filter(
      (record) => record.employee === current
    );
    const todayRows = attendanceRows.filter((record) => record.date === today());
    const todayAttendance = todayRows[0];
    const thisMonth = attendanceRows.filter(
      (record) => String(record.date || '').slice(0, 7) === monthStart()
    );
    const monthCounts = statusCounts(thisMonth);
    const rate = attendanceRate(thisMonth);
    const attendanceText = todayAttendance?.status || 'Not marked';
    const assignedJobs = currentJobs().filter(
      (job) => Array.isArray(job.members) && job.members.includes(current)
    );
    const inProgressJobs = assignedJobs.filter((job) => jobStatus(job) === 'In Progress').length;
    const waitingForReview = assignedJobs.filter(
      (job) => jobStatus(job) === 'Completion Submitted'
    ).length;
    const monthTotal =
      monthCounts.present + monthCounts.halfDay + monthCounts.absent + monthCounts.paidLeave;
    const modules = [
      ['Attendance', 'Mark your attendance', 'attendance', 'green', 'attendance'],
      ['Trip / Advance', 'Create trip & request advance', 'car', 'blue', 'ledger'],
      ['Material Purchase', 'Buy materials & upload bill', 'cart', 'blue', 'purchases'],
      ['Expenses', 'Submit expenses with bill', 'wallet', 'orange', 'expenses'],
      ['Group Trip', 'Manage group trips & shares', 'group', 'green', 'expenses'],
      ['My Report', 'View your reports', 'chart', 'cyan', 'reports'],
      ['Salary Advance', 'Request or view salary advances', 'money', 'orange', 'ledger'],
      ['Salary Report', 'View monthly salary calculation', 'chart', 'blue', 'salaryreport'],
      ['Settings', 'Profile and account settings', 'settings', 'teal', 'profile']
    ];

    return `
      <div class="nt-dashboard nt-employee">
        ${heroHeader(name, roleLabel, false)}
        <button class="nt-attendance-panel" type="button" onclick="go('attendance')" aria-label="Open attendance">
          <span class="nt-today-status">
            <span class="nt-status-check">${icon('check')}</span>
            <span class="nt-status-copy"><small class="nt-eyebrow">Today's Attendance</small><strong class="nt-status-value">${esc(attendanceText)}</strong></span>
            ${icon('more', 'nt-chevron')}
          </span>
          <span class="nt-month-summary">
            <span class="nt-month-copy"><small class="nt-eyebrow">This Month</small><strong class="nt-month-value">${monthCounts.present} / ${monthTotal}</strong></span>
            <span class="nt-ring" style="--rate:${rate || 0}" data-label="${rate === null ? '—' : `${rate}%`}" aria-label="Attendance rate ${rate === null ? 'not available' : `${rate}%`}"></span>
          </span>
        </button>
        <section class="nt-job-section" aria-label="My assigned jobs">
          <h2 class="nt-section-heading"><span>${icon('document')}My Jobs</span><button class="nt-section-link" type="button" onclick="go('jobs')">View All →</button></h2>
          <p class="nt-job-summary"><span>${assignedJobs.length} assigned</span><span>${inProgressJobs} in progress · ${waitingForReview} awaiting review</span></p>
          <div class="nt-job-actions">
            <button class="nt-module-card blue" type="button" onclick="go('jobs')">
              <span class="nt-module-icon">${icon('document')}</span><b>View Jobs</b><small>See assigned work and details</small>
            </button>
            <button class="nt-module-card green" type="button" onclick="go('completion')">
              <span class="nt-module-icon">${icon('camera')}</span><b>Update Job Completion</b><small>Upload required job photos</small>
            </button>
          </div>
          <p class="nt-job-summary" style="margin:8px 2px 0">Completion is sent for Owner review only after photo upload succeeds.</p>
        </section>
        <section class="nt-module-grid" aria-label="Employee services">
          ${modules.map(([title, subtitle, iconName, color, destination]) => `
            <button class="nt-module-card ${color}" type="button" onclick="go('${destination}')">
              <span class="nt-module-icon">${icon(iconName)}</span>
              <b>${esc(title)}</b>
              <small>${esc(subtitle)}</small>
            </button>`).join('')}
        </section>
        <section class="nt-month-card" aria-label="Monthly attendance summary">
          <h2 class="nt-section-heading"><span>${icon('approval')}Monthly Summary</span></h2>
          <div class="nt-month-status-grid">
            ${monthStatus('check', monthCounts.present, 'Present', '#119b55')}
            ${monthStatus('calendar', monthCounts.halfDay, 'Half-Day', '#e7a400')}
            ${monthStatus('cross', monthCounts.absent, 'Absent', '#df3750')}
            ${monthStatus('car', monthCounts.paidLeave, 'Paid Leave', '#7048d6')}
          </div>
        </section>
      </div>`;
  }

  function ownerDashboard() {
    const name = people[current] || 'Owner';
    const attendanceRows = db.attendance || [];
    const todayRows = attendanceRows.filter((record) => record.date === today());
    const monthRows = attendanceRows.filter(
      (record) => String(record.date || '').slice(0, 7) === monthStart()
    );
    const counts = statusCounts(todayRows);
    const rate = attendanceRate(monthRows);
    const employees = Array.isArray(appEmployees) ? appEmployees : [];
    const jobs = currentJobs();
    const activeJobs = jobs.filter(
      (job) => !['Completed', 'Approved', 'Rejected', 'Cancelled'].includes(jobStatus(job))
    );
    const completedJobs = jobs.filter((job) =>
      ['Completed', 'Approved'].includes(jobStatus(job))
    );
    const pendingApprovals = jobs.filter((job) =>
      ['Pending', 'Completion Submitted', 'Approval Pending'].includes(jobStatus(job))
    );
    const presentToday = uniqueAttendanceCount(todayRows, ['Present', 'Late', 'On Duty']);
    const absentToday = uniqueAttendanceCount(todayRows, ['Absent']);
    const halfDayToday = uniqueAttendanceCount(todayRows, ['Half-Day']);
    const markedToday = new Set(
      todayRows.map((record) => record.employee || record.employeePhone).filter(Boolean)
    );
    const notMarkedToday = Math.max(0, employees.length - markedToday.size);
    const yesterdayAutomaticAbsences = uniqueAttendanceCount(
      attendanceRows.filter(
        (record) =>
          record.date === previousDateKey() &&
          record.source === 'automatic_midnight' &&
          String(record.status || '').toLowerCase() === 'absent'
      ),
      ['Absent']
    );
    const employeesOnLeave = uniqueAttendanceCount(todayRows, [
      'Paid Leave',
      'Unpaid Leave',
      'Leave'
    ]);
    const loadErrors = [
      typeof employeeRosterError !== 'undefined' ? employeeRosterError : '',
      typeof attendanceLoadError !== 'undefined' ? attendanceLoadError : '',
      typeof jobError !== 'undefined' ? jobError : ''
    ].filter(Boolean);
    const actionItems = [
      ['Employee Management', 'people', 'blue', 'settings'],
      ['Approval Entries', 'approval', 'green', 'jobs'],
      ['All Quotations', 'document', 'purple', 'quotation'],
      ['Reports', 'chart', 'blue', 'reports'],
      ['Salary Processing', 'money', 'orange', 'salaryreport'],
      ['Company Settings', 'settings', 'teal', 'companySettings']
    ];

    return `
      <div class="nt-dashboard nt-owner">
        ${heroHeader(name, 'Owner (Admin)', true)}
        <section class="nt-owner-stats" aria-label="Company dashboard statistics">
          ${ownerStat('people', employees.length, 'Total Employees', 'blue', employeeRosterLoading)}
          ${ownerStat('check', presentToday, 'Present Today', 'green', attendanceLoading)}
          ${ownerStat('calendar', halfDayToday, 'Half-Day Today', 'orange', attendanceLoading)}
          ${ownerStat('cross', absentToday, 'Absent Today', 'red', attendanceLoading)}
          ${ownerStat('people', employeeRosterError ? '—' : notMarkedToday, 'Not Marked Today', 'blue', attendanceLoading || employeeRosterLoading)}
          ${ownerStat('palm', employeesOnLeave, 'Employees on Leave', 'orange', attendanceLoading)}
          ${ownerStat('car', activeJobs.length, 'Active Jobs', 'blue', jobsLoading)}
          ${ownerStat('approval', completedJobs.length, 'Completed Jobs', 'green', jobsLoading)}
          ${ownerStat('document', pendingApprovals.length, 'Pending Approvals', 'orange', jobsLoading)}
          ${ownerStat('money', '—', 'Monthly Expenses', 'red', false)}
        </section>
        <div class="nt-auto-attendance-summary" role="status">Automatically marked absent after midnight yesterday: ${yesterdayAutomaticAbsences}</div>
        ${loadErrors.length
          ? `<div class="nt-admin-error" role="alert">Some dashboard data could not be loaded: ${esc(loadErrors.join(' · '))}</div>`
          : ''}
        <section>
          <h2 class="nt-section-heading"><span>${icon('chart')}Company Analytics</span><button class="nt-section-link" type="button" onclick="go('reports')">View Reports →</button></h2>
          <div class="nt-analytics-grid">
            <div class="nt-chart-card">
              <h3 class="nt-chart-title">Monthly Attendance</h3>
              ${weeklyAttendanceChart(monthRows)}
            </div>
            <div class="nt-chart-card">
              <h3 class="nt-chart-title">Job Completion</h3>
              ${jobCompletionChart(jobs)}
            </div>
          </div>
        </section>
        <section>
          <h2 class="nt-section-heading"><span>${icon('money')}Finance Summary</span><button class="nt-section-link" type="button" onclick="go('more')">Open Finance →</button></h2>
          <div class="nt-finance-summary">
            ${financeItem('Monthly Expenses')}
            ${financeItem('Material Purchases')}
            ${financeItem('Salary Payable')}
            ${financeItem('Salary Paid')}
          </div>
        </section>
        <section>
          <h2 class="nt-section-heading"><span>${icon('more')}Quick Actions</span><button class="nt-section-link" type="button" onclick="go('more')">View All →</button></h2>
          <div class="nt-owner-actions">
            ${actionItems.map(([title, iconName, color, destination]) => `
              <button class="nt-quick-card ${color}" type="button" onclick="go('${destination}')">
                <span class="nt-quick-icon">${icon(iconName)}</span><b>${esc(title)}</b>
              </button>`).join('')}
          </div>
        </section>
        <section class="nt-activity-card">
          <h2 class="nt-section-heading"><span>${icon('chart')}Recent Activities</span><button class="nt-section-link" type="button" onclick="go('jobs')">View All →</button></h2>
          ${recentActivities(jobs)}
        </section>
      </div>`;
  }

  function uniqueAttendanceCount(records, statuses) {
    const allowed = new Set(statuses.map((status) => status.toLowerCase()));
    return new Set(
      records
        .filter((record) => allowed.has(String(record.status || '').toLowerCase()))
        .map((record) => record.employee || record.employeePhone)
        .filter(Boolean)
    ).size;
  }

  function weeklyAttendanceChart(records) {
    const weekly = [0, 0, 0, 0, 0];
    records.forEach((record) => {
      const day = Number(String(record.date || '').slice(8, 10));
      if (!Number.isFinite(day) || day < 1 || day > 31) return;
      const week = Math.min(4, Math.floor((day - 1) / 7));
      const status = String(record.status || '').toLowerCase().replace(/[\s_-]/g, '');
      if (status === 'present' || status === 'late' || status === 'onduty') {
        weekly[week] += 1;
      } else if (status === 'halfday') {
        weekly[week] += 0.5;
      }
    });
    const maximum = Math.max(1, ...weekly);
    return `<div class="nt-week-chart" role="img" aria-label="Present attendance by week: ${weekly.join(', ')}">
      ${weekly.map((value, index) => `
        <div class="nt-week-column">
          <b>${value}</b>
          <span class="nt-week-bar" style="height:${value ? Math.max(5, (value / maximum) * 63) : 3}px"></span>
          <small>W${index + 1}</small>
        </div>`).join('')}
    </div>`;
  }

  function jobCompletionChart(jobs) {
    const completed = jobs.filter((job) =>
      ['Completed', 'Approved'].includes(jobStatus(job))
    ).length;
    const pending = jobs.filter((job) =>
      ['Pending', 'Completion Submitted', 'Approval Pending'].includes(jobStatus(job))
    ).length;
    const active = jobs.filter(
      (job) => !['Completed', 'Approved', 'Rejected', 'Cancelled'].includes(jobStatus(job))
    ).length;
    const maximum = Math.max(1, completed, pending, active);
    const rows = [
      ['Completed', completed, 'complete'],
      ['Active', active, ''],
      ['Pending review', pending, 'pending']
    ];
    return `<div class="nt-job-chart" role="img" aria-label="Job status counts: ${rows.map(([label, count]) => `${label} ${count}`).join(', ')}">
      ${rows.map(([label, count, className]) => `
        <div>
          <div class="nt-job-bar-label"><span>${label}</span><b>${count}</b></div>
          <div class="nt-job-bar-track"><div class="nt-job-bar-fill ${className}" style="width:${(count / maximum) * 100}%"></div></div>
        </div>`).join('')}
    </div>`;
  }

  function financeItem(label) {
    return `<div class="nt-finance-item"><small>${esc(label)}</small><b>Not connected</b><em>No Firebase records configured</em></div>`;
  }

  function heroHeader(name, roleLabel, isOwner) {
    const currentDate = new Date();
    const dateText = isOwner
      ? currentDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
      : displayDate();
    return `
      <header class="nt-hero ${isOwner ? 'owner' : ''}">
        <div class="nt-hero-top">
          <div class="nt-logo">
            <svg class="nt-logo-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">${paths.logo}</svg>
            <div class="nt-logo-copy"><div class="nt-logo-name">NEXT <em>TECH</em></div><div class="nt-logo-caption">SOLUTION</div></div>
          </div>
          <div class="nt-header-actions">
            <span class="nt-header-icon" aria-label="Notifications">${icon('bell')}</span>
            ${isOwner ? `<button class="nt-header-icon" type="button" onclick="go('companySettings')" aria-label="Company settings">${icon('settings')}</button>` : ''}
          </div>
        </div>
        <div class="nt-profile-row">
          <span class="nt-avatar" aria-label="${esc(name)}">${esc(initials(name))}</span>
          <div class="nt-profile-copy">
            <h1 class="nt-person-name">${esc(name)}</h1>
            <span class="nt-role-line">${isOwner ? icon('approval') : icon('check')}${esc(roleLabel)}</span>
          </div>
          <span class="nt-date-pill">${icon('calendar')}${esc(dateText)}${icon('chevron')}</span>
        </div>
      </header>`;
  }

  function monthStatus(iconName, count, label, color) {
    return `<div class="nt-month-status" style="color:${color}">${icon(iconName)}<strong>${count}</strong><small>${esc(label)}</small></div>`;
  }

  function ownerStat(iconName, value, label, color, loading) {
    const shownValue = loading ? '…' : value;
    return `<div class="nt-owner-stat ${color}"><span class="nt-owner-stat-icon">${icon(iconName)}</span><div class="nt-owner-stat-label">${esc(label)}</div><div class="nt-owner-stat-value">${esc(String(shownValue))}</div></div>`;
  }

  function overviewItem(iconName, title, value, note, color) {
    return `<div class="nt-overview-item" style="--item:${color}"><span class="nt-overview-icon">${icon(iconName)}</span><span class="nt-overview-copy"><small>${esc(title)}</small><b>${esc(value)}</b><em>${esc(note)}</em></span></div>`;
  }

  function recentActivities(jobs) {
    const recent = jobs.slice().sort((a, b) => {
      const aTime = Number(a.createdAtMillis) || Date.parse(a.date || '') || 0;
      const bTime = Number(b.createdAtMillis) || Date.parse(b.date || '') || 0;
      return bTime - aTime;
    }).slice(0, 3);
    if (!recent.length) {
      return '<div class="nt-empty">No recent Firebase job activity.</div>';
    }

    return `<div class="nt-activity-list">${recent.map((job) => {
      const status = jobStatus(job) || 'Updated';
      const employee = job.employeeName || people[job.employee] || 'Employee';
      return `<div class="nt-activity-row">
        <span class="nt-activity-mark">${icon('check')}</span>
        <span class="nt-activity-copy"><b>${esc(job.site || job.title || 'Job update')}</b><small>${esc(employee)} · ${esc(dateLabel(job.date))}</small></span>
        <span class="nt-activity-status">${esc(status)}</span>
      </div>`;
    }).join('')}</div>`;
  }

  function more() {
    const isOwner = owner();
    const modules = isOwner
      ? [
          ['Employee Management', 'people', 'settings'],
          ['Approvals', 'approval', 'jobs'],
          ['Quotations', 'document', 'quotation'],
          ['Reports', 'chart', 'reports'],
          ['Salary Processing', 'money', 'salaryreport'],
          ['Company Settings', 'settings', 'companySettings'],
          ['Attendance', 'attendance', 'attendance'],
          ['Locations', 'pin', 'location'],
          ['Trip & Advance Approval', 'wallet', 'ledger'],
          ['Expenses & Group Expense', 'wallet', 'expenses'],
          ['Materials', 'cart', 'purchases'],
          ['Profile & Logout', 'people', 'profile']
        ]
      : [
          ['Attendance', 'attendance', 'attendance'],
          ['View Assigned Jobs', 'document', 'jobs'],
          ['Update Job Completion', 'camera', 'completion'],
          ['Trip / Advance', 'car', 'ledger'],
          ['Material Purchase', 'cart', 'purchases'],
          ['Quotation', 'document', 'quotation'],
          ['Expenses & Group Trips', 'wallet', 'expenses'],
          ['Site Visit & Location', 'pin', 'location'],
          ['Upload Bill / Photo', 'camera', 'uploads'],
          ['My Report', 'chart', 'reports'],
          ['Salary Advance', 'money', 'ledger'],
          ['Salary Report', 'chart', 'salaryreport'],
          ['Settings', 'settings', 'profile'],
          ['Profile & Logout', 'people', 'profile']
        ];
    document.getElementById('screen').innerHTML = `
      <section>
        <h2 class="nt-section-heading">More Services</h2>
        <div class="nt-more-grid">${modules.map(([label, iconName, destination]) => `
          <button class="nt-more-card" type="button" onclick="go('${destination}')">${icon(iconName)}<b>${esc(label)}</b></button>`).join('')}
        </div>
      </section>`;
    document.getElementById('who').textContent = 'More';
  }

  function updateBottomNavigation() {
    const tabs = owner()
      ? [
          ['Home', 'home', 'dashboard'],
          ['Employees', 'people', 'settings'],
          ['Jobs', 'approval', 'jobs'],
          ['Attendance', 'attendance', 'attendance'],
          ['More', 'more', 'more']
        ]
      : [
          ['Home', 'home', 'dashboard'],
          ['Quotation', 'document', 'quotation'],
          ['Report', 'chart', 'reports'],
          ['Profile', 'people', 'profile'],
          ['More', 'more', 'more']
        ];
    const activeDestination = page === 'uploads' || page === 'companySettings'
      ? 'more'
      : page;
    document.getElementById('bottomnav').innerHTML = tabs.map(
      ([label, iconName, destination]) =>
        `<button class="${activeDestination === destination ? 'selected' : ''}" type="button" onclick="go('${destination}')"><span>${icon(iconName)}</span>${label}</button>`
    ).join('');
  }

  function dashboard() {
    requestDashboardData();
    document.getElementById('screen').innerHTML = owner()
      ? ownerDashboard()
      : employeeDashboard();
  }

  window.dashboard = dashboard;
  window.go = function (destination) {
    if (destination === 'companySettings' || destination === 'uploads') {
      if (destination === 'companySettings' && !owner()) return;
      page = destination;
      window.render();
      return;
    }
    if (destination === 'dashboard') dashboardDataRequested = false;
    originalGo(destination);
  };
  window.render = function () {
    if (page === 'more') {
      more();
    } else if (page === 'companySettings') {
      companySettings();
    } else if (page === 'uploads') {
      uploads();
    } else {
      originalRender();
    }
    updateBottomNavigation();
  };

  ['onAttendanceLoaded', 'onJobsLoaded', 'onEmployeesLoaded'].forEach((name) => {
    const callback = window[name];
    if (typeof callback !== 'function') return;
    window[name] = function (payload) {
      callback(payload);
      if (page === 'dashboard') dashboard();
    };
  });

  if (page === 'dashboard') dashboard();
  updateBottomNavigation();
})();
