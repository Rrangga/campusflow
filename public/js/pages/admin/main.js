/** Pintu masuk modul Admin; diimpor dinamis oleh main.js agar mahasiswa tidak mengunduhnya. */
import { initAssignments } from './assignments.js';
import { initAdmin, renderAdmin } from './index.js';
import { initSurveyResults } from './survey-results.js';
import { initSurveys } from './surveys.js';
import { initUsers } from './users.js';

initAdmin();
initAssignments();
initUsers();
initSurveys();
initSurveyResults();

export { renderAdmin };
