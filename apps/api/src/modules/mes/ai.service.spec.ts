import { fatBookedAfter } from './ai.service';

describe('fatBookedAfter', () => {
  const order = { id: 'o1', due: '2027-01-07T06:00:00.000Z' };
  const fat = (fatNo: string, at: string, orderIds = ['o1']) => ({ fatNo, at, orderIds });

  it('names the test booked after the date the order is measured against', () => {
    expect(fatBookedAfter(order, [fat('FAT-0021', '2027-01-10T04:00:00.000Z')])).toEqual({ fatNo: 'FAT-0021', fatAt: '2027-01-10T04:00:00.000Z' });
  });
  it('says nothing when the test is booked on or before that date', () => {
    expect(fatBookedAfter(order, [fat('FAT-0021', '2027-01-05T04:00:00.000Z'), fat('FAT-0022', order.due)])).toEqual({});
  });
  it('reads only the tests of the order itself', () => {
    expect(fatBookedAfter(order, [fat('FAT-0030', '2027-01-20T04:00:00.000Z', ['o2'])])).toEqual({});
  });
  it('takes the last one when several are booked after the date', () => {
    expect(fatBookedAfter(order, [fat('FAT-0021', '2027-01-10T04:00:00.000Z'), fat('FAT-0023', '2027-01-12T04:00:00.000Z'), fat('FAT-0022', '2027-01-08T04:00:00.000Z')]).fatNo).toBe('FAT-0023');
  });
  it('says nothing for an order with no date', () => {
    expect(fatBookedAfter({ id: 'o1', due: null }, [fat('FAT-0021', '2027-01-10T04:00:00.000Z')])).toEqual({});
  });
});
