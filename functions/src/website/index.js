/**
 * The group website's CMS: content and approval, the site rebuild, the public
 * forms and the staff profile sync. Job positions live in ../hr-central.
 * See docs/WEBSITE_CMS.md.
 */

'use strict';

module.exports = {
  ...require('./websiteContent'),
  ...require('./websitePublish'),
  websiteEnquiry: require('./websiteEnquiry').websiteEnquiry,
  ...require('./websiteApplication'),
  ...require('./websitePersonSync'),
};
