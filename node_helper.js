'use strict';

const NodeHelper = require('node_helper');
const si = require('systeminformation');
const axios = require('axios');

module.exports = NodeHelper.create({
  start: function () {
    console.log('Starting node helper: ' + this.name);
  },

  socketNotificationReceived: function (notification, payload) {
    if (notification === 'CONFIG') {
      this.config = payload;
      this.getStats();
      // Clear existing interval if any and set new one
      if (this.interval) clearInterval(this.interval);
      this.interval = setInterval(() => {
        this.getStats();
      }, this.config.updateInterval);
    }
    else if (notification === 'ALERT') {
      this.config = payload.config;
      axios.get(this.config.baseURLSyslog, {
        params: {
          type: payload.type,
          message: payload.message
        }
      }).then(response => {
        console.log("MMM-SystemStats: Syslog notification sent. Response: " + response.status);
      }).catch(error => {
        console.error("MMM-SystemStats: Error sending syslog notification:", error.message);
      });
    }
  },

  async getStats() {
    try {
      // Fetch system data in parallel
      const [temp, load, mem, time, fs] = await Promise.all([
        si.cpuTemperature(),
        si.currentLoad(),
        si.mem(),
        si.time(),
        si.fsSize()
      ]);

      const stats = {};

      // 1. CPU Temperature
      let temperature = temp.main || 0;
      if (this.config.units === 'imperial') {
        temperature = (temperature * 9 / 5) + 32;
        stats.cpuTemp = temperature.toFixed(1) + '°F';
      } else {
        stats.cpuTemp = temperature.toFixed(1) + '°C';
      }

      // 2. System Load (1 min average)
      stats.sysLoad = [load.avgLoad.toFixed(2)];

      // 3. RAM Usage (Available %)
      // Using 'available' instead of 'free' because Linux buffers/cache should count as available memory
      // The original module expect "percentage of free memory"
      stats.freeMem = ((mem.available / mem.total) * 100).toFixed(1);

      // 4. Uptime
      stats.upTime = [time.uptime];

      // 5. Disk Free Space
      // Find the main partition (usually / or C:)
      const rootFs = fs.find(f => f.mount === '/' || f.mount === 'C:') || fs[0];
      if (rootFs) {
        // Formating like "15.2G" or "45%"
        const freeGB = (rootFs.available / 1024 / 1024 / 1024).toFixed(1);
        stats.freeSpace = freeGB + 'GB (' + ((rootFs.available / rootFs.size) * 100).toFixed(0) + '%)';
      } else {
        stats.freeSpace = 'N/A';
      }

      this.sendSocketNotification('STATS', stats);
    } catch (e) {
      console.error('MMM-SystemStats Error:', e);
    }
  }
});
