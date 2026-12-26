const { getUnitDealParkings } = require('./salesStatusGroups');

// 成交總價（萬）＝房屋成交價＋成交車位。車位以 salesParkings 為準：戶別上的「持有車位」與
// price_transaction_total 都是儲存當下的快照，可能過時；兩者皆無值時才退回儲存的總價
function dealTotalWan(household, parkings) {
  const house = Number(household?.price_transaction_house) || 0;
  const parking = getUnitDealParkings(household?.unitId, parkings, household?.salesStatus_backend)
    .reduce((sum, spot) => sum + (Number(spot.price_transaction) || 0), 0);
  const total = house > 0 || parking > 0 ? house + parking : (Number(household?.price_transaction_total) || 0);
  return Math.round(total * 100) / 100;
}

module.exports = { dealTotalWan };
